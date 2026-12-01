import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeProjects, normalizeToday, normalizeIdeas, mergeIdeas, newIdea,
  isStale, statusLabel, formatDateFr, emptyState,
} from '../js/model.js';

test('normalizeProjects(null) renvoie une liste vide', () => {
  assert.deepEqual(normalizeProjects(null), []);
});

test('normalizeProjects tolère les champs manquants', () => {
  const [p] = normalizeProjects({ projects: [{ name: 'X' }] });
  assert.equal(p.status, 'en-cours');
  assert.equal(p.progress, 0);
  assert.deepEqual(p.history, []);
  assert.equal(p.name, 'X');
});

test('normalizeProjects remplace un statut inconnu par en-cours', () => {
  const [p] = normalizeProjects({ projects: [{ name: 'X', status: 'bizarre' }] });
  assert.equal(p.status, 'en-cours');
});

test('normalizeProjects trie par statut puis par date décroissante', () => {
  const out = normalizeProjects({ projects: [
    { id: 'a', status: 'termine' },
    { id: 'b', status: 'en-cours', updatedAt: '2026-01-01T00:00:00Z' },
    { id: 'c', status: 'en-pause' },
    { id: 'd', status: 'en-cours', updatedAt: '2026-02-01T00:00:00Z' },
    { id: 'e', status: 'abandonne' },
  ] });
  assert.deepEqual(out.map((p) => p.id), ['d', 'b', 'c', 'a', 'e']);
});

test('normalizeProjects borne progress entre 0 et 100', () => {
  const out = normalizeProjects({ projects: [{ id: 'a', progress: 140 }, { id: 'b', progress: -5 }] });
  assert.deepEqual(out.map((p) => p.progress).sort((x, y) => x - y), [0, 100]);
});

test('normalizeToday tolère null et des tâches incomplètes', () => {
  assert.deepEqual(normalizeToday(null), { date: null, tasks: [] });
  const t = normalizeToday({ date: '2026-12-02', tasks: [{ title: 'A' }] });
  assert.equal(t.date, '2026-12-02');
  assert.deepEqual(t.tasks[0], { title: 'A', time: null, done: false, claude: false });
});

test('normalizeIdeas trie par date décroissante et tolère null', () => {
  assert.deepEqual(normalizeIdeas(null), []);
  const out = normalizeIdeas({ ideas: [
    { id: '1', text: 'a', createdAt: '2026-01-01T00:00:00Z' },
    { id: '2', text: 'b', createdAt: '2026-03-01T00:00:00Z' },
  ] });
  assert.deepEqual(out.map((i) => i.id), ['2', '1']);
  assert.equal(out[0].status, 'nouvelle');
});

test('mergeIdeas fait l\'union par id, la version distante gagne', () => {
  const out = mergeIdeas([{ id: 'a', text: 'r' }], [{ id: 'a', text: 'p' }, { id: 'b', text: 'q' }]);
  assert.equal(out.length, 2);
  assert.equal(out.find((i) => i.id === 'a').text, 'r');
});

test('une idée sans id n\'est pas perdue et reçoit un id stable', () => {
  const raw = { ideas: [{ text: 'écrite par Claude', createdAt: '2026-12-01T09:00:00Z' }, { id: 7, text: 'num' }] };
  const a = normalizeIdeas(raw);
  const b = mergeIdeas(normalizeIdeas(raw), []);
  assert.equal(a.length, 2);
  assert.equal(b.length, 2);
  assert.deepEqual(a.map((i) => i.id), normalizeIdeas(raw).map((i) => i.id));
  assert.ok(a.every((i) => typeof i.id === 'string' && i.id.length > 0));
  assert.ok(a.some((i) => i.id === '7'));
});

test('newIdea refuse un texte vide et coupe les espaces', () => {
  assert.throws(() => newIdea('  ', new Date()));
  const i = newIdea(' Café ', new Date('2026-12-01T09:00:00Z'));
  assert.equal(i.text, 'Café');
  assert.equal(i.status, 'nouvelle');
  assert.equal(i.createdAt, '2026-12-01T09:00:00.000Z');
  assert.match(i.id, /^i-\d+-[a-z0-9]{4}$/);
});

test('isStale compare la date locale du jour', () => {
  assert.equal(isStale('2026-12-01', new Date(2026, 11, 2, 8)), true);
  assert.equal(isStale('2026-12-02', new Date(2026, 11, 2, 8)), false);
  assert.equal(isStale(null, new Date()), true);
});

test('statusLabel renvoie le libellé français', () => {
  assert.equal(statusLabel('termine'), 'Terminé');
  assert.equal(statusLabel('en-pause'), 'En pause');
});

test('formatDateFr formate en français court', () => {
  assert.match(formatDateFr('2026-12-02T10:00:00'), /2 déc/);
  assert.match(formatDateFr('2026-12-02'), /^mer\.? 2 déc\.?$/);
});

test('emptyState quand aucune donnée', () => {
  assert.equal(emptyState({}), true);
  assert.equal(emptyState({ projects: [] }), false);
});
