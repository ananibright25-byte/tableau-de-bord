// Démarrage de l'appli : état, événements, réglages, synchronisation, service worker.

import { createStore } from './store.js';
import { createClient } from './github.js';
import { sync } from './sync.js';
import { newIdea } from './model.js';
import { render, renderProjectDialog } from './render.js';

const store = createStore();
const state = { cache: store.load(), pending: store.getPending(), status: 'idle' };

const $ = (id) => document.getElementById(id);
const draw = () => render(document, { ...state, now: new Date() });

async function runSync() {
  const settings = store.getSettings();
  if (!settings) {
    state.status = 'auth';
    draw();
    return;
  }
  if (!navigator.onLine) {
    state.status = 'offline';
    draw();
    return;
  }
  state.status = 'syncing';
  draw();
  const result = await sync({ client: createClient(settings), store });
  state.cache = result.cache;
  state.pending = store.getPending();
  state.status = result.ok ? 'ok' : result.error === 'other' ? 'error' : result.error;
  draw();
}

function openSettings() {
  const form = $('settings-form');
  const s = store.getSettings();
  if (s) {
    form.owner.value = s.owner;
    form.repo.value = s.repo;
    form.token.value = s.token;
  }
  // Échap ou retour Android ferment sans valeur : on repart de zéro pour ne
  // jamais réutiliser un ancien « save ».
  $('settings-dialog').returnValue = '';
  $('settings-dialog').showModal();
}

$('settings-btn').addEventListener('click', openSettings);
document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', openSettings));
$('sync-btn').addEventListener('click', runSync);
window.addEventListener('online', runSync);
window.addEventListener('offline', () => { state.status = 'offline'; draw(); });

$('settings-dialog').addEventListener('close', () => {
  if ($('settings-dialog').returnValue !== 'save') return;
  const form = $('settings-form');
  if (!form.checkValidity()) return;
  store.setSettings({ owner: form.owner.value, repo: form.repo.value, token: form.token.value });
  runSync();
});

$('idea-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('idea-input');
  let idea;
  try {
    idea = newIdea(input.value);
  } catch {
    input.focus();
    return;
  }
  try {
    store.addPending(idea);
  } catch {
    alert("Impossible d'enregistrer l'idée sur cet appareil (stockage plein).");
    return;
  }
  input.value = '';
  state.pending = store.getPending();
  draw();
  runSync();
});

$('project-list').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-project]');
  if (!btn) return;
  const project = (state.cache.projects || []).find((p) => p.id === btn.dataset.project);
  if (!project) return;
  renderProjectDialog(document, project);
  $('project-dialog').showModal();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

draw();
runSync();
