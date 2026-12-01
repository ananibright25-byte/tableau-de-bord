import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../js/github.js';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const unb64 = (s) => Buffer.from(s, 'base64').toString('utf8');

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    const r = responses.shift();
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      json: async () => r.body,
    };
  };
  fn.calls = calls;
  return fn;
}

const make = (fetchImpl) => createClient({ owner: 'me', repo: 'data', token: 'TOKEN', fetchImpl });

test('getJson décode le base64 en UTF-8 et renvoie le sha', async () => {
  // GitHub coupe le base64 en lignes de 60 caractères avec des \n
  const content = b64('{"t":"Café 📶"}').replace(/(.{8})/g, '$1\n');
  const f = fakeFetch([{ status: 200, body: { content, encoding: 'base64', sha: 'abc' } }]);
  const r = await make(f).getJson('projects.json');
  assert.equal(r.data.t, 'Café 📶');
  assert.equal(r.sha, 'abc');
  assert.equal(f.calls[0].url, 'https://api.github.com/repos/me/data/contents/projects.json');
});

test('getJson: 404 renvoie data null', async () => {
  const r = await make(fakeFetch([{ status: 404, body: {} }])).getJson('x.json');
  assert.deepEqual(r, { data: null, sha: null });
});

test('getJson: JSON invalide est signalé invalid pour ne pas être écrasé', async () => {
  const r = await make(fakeFetch([{ status: 200, body: { content: b64('{oops'), encoding: 'base64', sha: 's' } }])).getJson('x.json');
  assert.deepEqual(r, { data: null, sha: 's', invalid: true });
});

test('getJson: fichier trop gros (encoding none, contenu vide) est signalé invalid', async () => {
  const r = await make(fakeFetch([{ status: 200, body: { content: '', encoding: 'none', sha: 's' } }])).getJson('x.json');
  assert.equal(r.invalid, true);
  assert.equal(r.data, null);
});

test('checkRepo: 404 du dépôt lève une erreur 404 (jeton sans accès ou faute de frappe)', async () => {
  const f = fakeFetch([{ status: 404, body: {} }]);
  await assert.rejects(make(f).checkRepo(), (e) => e.status === 404);
  assert.equal(f.calls[0].url, 'https://api.github.com/repos/me/data');
});

test('checkRepo: dépôt accessible ne lève rien', async () => {
  await make(fakeFetch([{ status: 200, body: { private: true } }])).checkRepo();
});

test('getJson: 401 lève une erreur avec status 401', async () => {
  await assert.rejects(make(fakeFetch([{ status: 401, body: {} }])).getJson('x.json'), (e) => e.status === 401);
});

test('les en-têtes portent le jeton Bearer et la version d\'API', async () => {
  const f = fakeFetch([{ status: 404, body: {} }]);
  await make(f).getJson('x.json');
  const h = f.calls[0].opts.headers;
  assert.equal(h.Authorization, 'Bearer TOKEN');
  assert.equal(h['X-GitHub-Api-Version'], '2022-11-28');
  assert.equal(f.calls[0].opts.cache, 'no-store');
});

test('putJson envoie le sha et un contenu UTF-8 fidèle', async () => {
  const f = fakeFetch([{ status: 200, body: { content: { sha: 'new' } } }]);
  const data = { ideas: [{ text: 'Idée 🍋 à tester' }] };
  const r = await make(f).putJson('ideas.json', data, 'old', 'msg');
  assert.equal(r.sha, 'new');
  const body = JSON.parse(f.calls[0].opts.body);
  assert.equal(f.calls[0].opts.method, 'PUT');
  assert.equal(body.sha, 'old');
  assert.equal(body.message, 'msg');
  assert.deepEqual(JSON.parse(unb64(body.content)), data);
});

test('putJson sans sha n\'envoie pas de champ sha (création)', async () => {
  const f = fakeFetch([{ status: 201, body: { content: { sha: 'n' } } }]);
  await make(f).putJson('ideas.json', {}, null, 'm');
  assert.equal('sha' in JSON.parse(f.calls[0].opts.body), false);
});

test('putJson: 409 lève une erreur avec status 409', async () => {
  await assert.rejects(make(fakeFetch([{ status: 409, body: {} }])).putJson('x', {}, 's', 'm'), (e) => e.status === 409);
});
