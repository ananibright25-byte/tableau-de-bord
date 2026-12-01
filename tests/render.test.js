import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ideasForView, statusText } from '../js/render.js';

test('ideasForView montre les idées en attente en premier, marquées pending, sans doublon', () => {
  const out = ideasForView(
    [{ id: 'r', text: 'distante', createdAt: '2026-12-01T00:00:00Z', status: 'nouvelle' }],
    [{ id: 'p', text: 'locale', createdAt: '2026-12-02T00:00:00Z' }, { id: 'r', text: 'déjà envoyée' }],
  );
  assert.deepEqual(out.map((i) => [i.id, i.pending]), [['p', true], ['r', false]]);
});

test('statusText donne le texte de l\'en-tête selon l\'état', () => {
  assert.equal(statusText({ status: 'syncing' }), 'Synchronisation…');
  assert.equal(statusText({ status: 'offline', cache: {} }), 'Hors connexion');
  assert.equal(statusText({ status: 'auth' }), 'Vérifiez vos réglages');
  assert.match(statusText({ status: 'ok', cache: { syncedAt: '2026-12-02T06:02:00' } }), /^⟳ synchronisé \d{2}:\d{2}$/);
  assert.equal(statusText({ status: 'idle', cache: {} }), '');
});
