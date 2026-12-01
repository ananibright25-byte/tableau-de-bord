// Affichage : construit le DOM à partir de l'état. Tout texte venant des
// données passe par textContent, jamais par innerHTML.

import { statusLabel, formatDateFr, isStale, emptyState, normalizeIdeas } from './model.js';

export function ideasForView(ideas, pending) {
  const sent = new Set((ideas || []).map((i) => i.id));
  const waiting = normalizeIdeas({ ideas: (pending || []).filter((i) => i && !sent.has(i.id)) })
    .map((i) => ({ ...i, pending: true }));
  return [...waiting, ...(ideas || []).map((i) => ({ ...i, pending: false }))];
}

export function statusText({ status, cache }) {
  switch (status) {
    case 'syncing': return 'Synchronisation…';
    case 'offline': return 'Hors connexion';
    case 'auth': return 'Vérifiez vos réglages';
    case 'error': return 'Synchronisation impossible, réessayez';
    case 'ok': {
      const d = new Date(cache?.syncedAt);
      if (Number.isNaN(d.getTime())) return '';
      const p = (n) => String(n).padStart(2, '0');
      return `⟳ synchronisé ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    default: return '';
  }
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

function renderToday(doc, today, now) {
  const list = doc.getElementById('today-list');
  const stale = doc.getElementById('today-stale');
  list.replaceChildren();
  if (!today) {
    stale.hidden = true;
    list.append(el('li', { class: 'empty-line', text: 'Pas encore de tâches chargées.' }));
    return;
  }
  stale.hidden = !(today.date && isStale(today.date, now));
  if (!stale.hidden) stale.textContent = `Tâches du ${formatDateFr(today.date)} (pas encore mises à jour aujourd'hui)`;
  if (!today.tasks.length) {
    list.append(el('li', { class: 'empty-line', text: 'Aucune tâche pour aujourd\'hui.' }));
    return;
  }
  for (const t of today.tasks) {
    list.append(el('li', { class: t.done ? 'done' : '' },
      el('span', { class: 'mark', text: t.done ? '✅' : '⏳', 'aria-label': t.done ? 'Fait' : 'À faire' }),
      el('span', { class: 'title', text: t.title + (t.claude ? ' 🤖' : '') }),
      el('span', { class: 'time', text: t.time || 'journée' })));
  }
}

function renderProjects(doc, projects) {
  const list = doc.getElementById('project-list');
  list.replaceChildren();
  if (!projects || !projects.length) {
    list.append(el('li', { class: 'muted', text: 'Aucun projet pour l\'instant.' }));
    return;
  }
  for (const p of projects) {
    const bar = el('span');
    bar.style.width = `${p.progress}%`;
    list.append(el('li', {},
      el('button', { type: 'button', dataset: { project: p.id } },
        el('div', { class: 'p-head' },
          el('span', { class: 'p-emoji', text: p.emoji, 'aria-hidden': 'true' }),
          el('span', { class: 'p-name', text: p.name }),
          el('span', { class: `badge ${p.status}`, text: statusLabel(p.status) })),
        p.step && el('div', { class: 'p-step', text: p.step }),
        el('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': String(p.progress), 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar),
        p.nextAction && el('div', { class: 'p-next', text: `→ ${p.nextAction}` }))));
  }
}

function renderIdeas(doc, ideas, pending) {
  const list = doc.getElementById('idea-list');
  list.replaceChildren();
  const view = ideasForView(ideas, pending);
  if (!view.length) {
    list.append(el('li', { class: 'muted', text: 'Notez votre première idée ci-dessus.' }));
    return;
  }
  for (const i of view) {
    list.append(el('li', { class: i.pending ? 'pending' : '' },
      el('span', { text: i.text }),
      el('span', { class: 'meta', text: formatDateFr(i.createdAt) })));
  }
}

export function render(doc, state) {
  const { cache = {}, pending = [], status, now = new Date() } = state;
  doc.getElementById('today-label').textContent =
    now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  doc.getElementById('sync-status').textContent = statusText({ status, cache });
  doc.getElementById('sync-btn').setAttribute('aria-busy', status === 'syncing' ? 'true' : 'false');
  doc.getElementById('empty').hidden = !(emptyState(cache) && !pending.length);
  renderToday(doc, cache.today, now);
  renderProjects(doc, cache.projects);
  renderIdeas(doc, cache.ideas, pending);
}

export function renderProjectDialog(doc, project) {
  doc.getElementById('pd-title').textContent = `${project.emoji} ${project.name}`;
  doc.getElementById('pd-status').textContent =
    `${statusLabel(project.status)} · ${project.progress} %` + (project.updatedAt ? ` · mis à jour le ${formatDateFr(project.updatedAt)}` : '');
  doc.getElementById('pd-step').textContent = project.step || '—';
  doc.getElementById('pd-next').textContent = project.nextAction || '—';
  doc.getElementById('pd-notes-wrap').hidden = !project.notes;
  doc.getElementById('pd-notes').textContent = project.notes;
  const hist = doc.getElementById('pd-history');
  hist.replaceChildren(...[...project.history].reverse().map((h) =>
    el('li', {}, el('span', { class: 'd', text: formatDateFr(h.date) }), el('span', { text: h.text }))));
  doc.getElementById('pd-history-wrap').hidden = !project.history.length;
}
