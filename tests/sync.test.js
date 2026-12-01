import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';
import { sync } from '../js/sync.js';
import { GithubError } from '../js/github.js';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

function fakeClient(files, { putErrors = [], getError = null, repoError = null } = {}) {
  const puts = [];
  return {
    puts,
    async checkRepo() {
      if (repoError) throw repoError;
      if (getError) throw getError;
    },
    async getJson(path) {
      if (getError) throw getError;
      return files[path] ?? { data: null, sha: null };
    },
    async putJson(path, data, sha, message) {
      puts.push({ path, data, sha, message });
      const err = putErrors.shift();
      if (err) throw err;
      files[path] = { data, sha: `sha${puts.length}` };
      return { sha: `sha${puts.length}` };
    },
  };
}

const FILES = () => ({
  'projects.json': { data: { projects: [{ id: 'p', name: 'Wi-Fi', status: 'en-cours' }] }, sha: 'p1' },
  'today.json': { data: { date: '2026-12-02', tasks: [{ title: 'A' }] }, sha: 't1' },
  'ideas.json': { data: { ideas: [{ id: 'r', text: 'distante', createdAt: '2026-12-01T00:00:00Z' }] }, sha: 'i1' },
});
const NOW = new Date('2026-12-02T08:00:00Z');

test('store garde réglages, cache et file d\'attente', () => {
  const store = createStore(memoryStorage());
  assert.equal(store.getSettings(), null);
  store.setSettings({ owner: 'o', repo: 'r', token: 't' });
  assert.deepEqual(store.getSettings(), { owner: 'o', repo: 'r', token: 't' });
  assert.deepEqual(store.load(), {});
  store.addPending({ id: 'a', text: 'x' });
  store.addPending({ id: 'b', text: 'y' });
  store.clearPending(['a']);
  assert.deepEqual(store.getPending().map((i) => i.id), ['b']);
});

test('store tolère un localStorage corrompu', () => {
  const s = memoryStorage();
  s.setItem('tdb.cache', '{oops');
  s.setItem('tdb.pending', 'nope');
  const store = createStore(s);
  assert.deepEqual(store.load(), {});
  assert.deepEqual(store.getPending(), []);
});

test('sync remplit le cache normalisé et syncedAt', async () => {
  const store = createStore(memoryStorage());
  const r = await sync({ client: fakeClient(FILES()), store, now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.cache.projects[0].name, 'Wi-Fi');
  assert.equal(r.cache.today.tasks[0].title, 'A');
  assert.equal(r.cache.ideas[0].id, 'r');
  assert.equal(r.cache.syncedAt, NOW.toISOString());
  assert.deepEqual(store.load(), r.cache);
});

test('sync envoie les idées en attente et vide la file', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'nouvelle', createdAt: '2026-12-02T07:00:00Z' });
  const client = fakeClient(FILES());
  const r = await sync({ client, store, now: NOW });
  assert.equal(r.ok, true);
  assert.equal(client.puts.length, 1);
  assert.equal(client.puts[0].sha, 'i1');
  assert.deepEqual(client.puts[0].data.ideas.map((i) => i.id).sort(), ['n', 'r']);
  assert.deepEqual(store.getPending(), []);
  assert.equal(r.cache.ideas.length, 2);
});

test('sync: 401 garde le cache et renvoie error "auth"', async () => {
  const store = createStore(memoryStorage());
  store.save({ projects: [{ id: 'old' }] });
  const r = await sync({ client: fakeClient({}, { getError: new GithubError(401) }), store, now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'auth');
  assert.deepEqual(r.cache, { projects: [{ id: 'old' }] });
  assert.deepEqual(store.load(), { projects: [{ id: 'old' }] });
});

test('sync: offline garde les idées en attente', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x' });
  const r = await sync({ client: fakeClient({}, { getError: new TypeError('Failed to fetch') }), store, now: NOW });
  assert.equal(r.error, 'offline');
  assert.equal(store.getPending().length, 1);
});

test('sync: 409 relit et réessaie une fois', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x', createdAt: '2026-12-02T07:00:00Z' });
  const client = fakeClient(FILES(), { putErrors: [new GithubError(409)] });
  const r = await sync({ client, store, now: NOW });
  assert.equal(r.ok, true);
  assert.equal(client.puts.length, 2);
  assert.deepEqual(store.getPending(), []);
});

test('sync: après un 409, renvoie avec le nouveau sha et les idées distantes ajoutées entre-temps', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x', createdAt: '2026-12-02T07:00:00Z' });
  const files = FILES();
  const client = fakeClient(files);
  const origPut = client.putJson;
  let first = true;
  client.putJson = async (path, data, sha, msg) => {
    if (first) {
      first = false;
      client.puts.push({ path, data, sha, msg });
      files['ideas.json'] = { data: { ideas: [...files['ideas.json'].data.ideas, { id: 'claude', text: 'ajoutée par Claude' }] }, sha: 'i2' };
      throw new GithubError(409);
    }
    return origPut(path, data, sha, msg);
  };
  const r = await sync({ client, store, now: NOW });
  assert.equal(r.ok, true);
  const second = client.puts[1];
  assert.equal(second.sha, 'i2');
  assert.deepEqual(second.data.ideas.map((i) => i.id).sort(), ['claude', 'n', 'r']);
});

test('sync: deux appels simultanés ne font qu\'une seule synchronisation', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x' });
  const client = fakeClient(FILES());
  let checks = 0;
  const origCheck = client.checkRepo;
  client.checkRepo = async () => { checks++; return origCheck(); };
  const [a, b] = await Promise.all([sync({ client, store, now: NOW }), sync({ client, store, now: NOW })]);
  assert.equal(checks, 1);
  assert.equal(client.puts.length, 1);
  assert.equal(a, b);
});

test('sync: deux 409 de suite gardent la file et renvoient ok:false', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x' });
  const client = fakeClient(FILES(), { putErrors: [new GithubError(409), new GithubError(409)] });
  const r = await sync({ client, store, now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'other');
  assert.equal(client.puts.length, 2);
  assert.equal(store.getPending().length, 1);
});

test('sync: projects.json ou today.json illisible garde la copie locale et signale une erreur', async () => {
  const store = createStore(memoryStorage());
  store.save({ projects: [{ id: 'gardé' }], today: { date: '2026-12-01', tasks: [] } });
  const files = FILES();
  files['projects.json'] = { data: null, sha: 'x', invalid: true };
  files['today.json'] = { data: null, sha: 'y', invalid: true };
  const r = await sync({ client: fakeClient(files), store, now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'other');
  assert.deepEqual(r.cache.projects, [{ id: 'gardé' }]);
  assert.deepEqual(r.cache.today, { date: '2026-12-01', tasks: [] });
  assert.deepEqual(store.load().projects, [{ id: 'gardé' }]);
  assert.equal(r.cache.ideas[0].id, 'r');
});

test('sync: dépôt introuvable (404) renvoie error "auth"', async () => {
  const store = createStore(memoryStorage());
  const r = await sync({ client: fakeClient(FILES(), { repoError: new GithubError(404) }), store, now: NOW });
  assert.equal(r.error, 'auth');
});

test('sync: 422 (fichier créé entre-temps) est réessayé comme un 409', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x' });
  const client = fakeClient(FILES(), { putErrors: [new GithubError(422)] });
  const r = await sync({ client, store, now: NOW });
  assert.equal(r.ok, true);
  assert.equal(client.puts.length, 2);
});

test('sync: ideas.json illisible n\'est jamais écrasé', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x' });
  const files = FILES();
  files['ideas.json'] = { data: null, sha: 'big', invalid: true };
  const client = fakeClient(files);
  const r = await sync({ client, store, now: NOW });
  assert.equal(client.puts.length, 0);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'other');
  assert.equal(store.getPending().length, 1);
});

test('une idée ajoutée pendant l\'envoi n\'est pas effacée', async () => {
  const store = createStore(memoryStorage());
  store.addPending({ id: 'n', text: 'x' });
  const client = fakeClient(FILES());
  const origPut = client.putJson;
  client.putJson = async (...a) => {
    store.addPending({ id: 'late', text: 'tard' });
    return origPut(...a);
  };
  await sync({ client, store, now: NOW });
  assert.deepEqual(store.getPending().map((i) => i.id), ['late']);
});
