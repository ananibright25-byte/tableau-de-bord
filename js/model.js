// Modèle de données : normalisation, tri, dates, idées.

export const STATUSES = ['en-cours', 'en-pause', 'termine', 'abandonne'];
const STATUS_LABELS = {
  'en-cours': 'En cours',
  'en-pause': 'En pause',
  termine: 'Terminé',
  abandonne: 'Abandonné',
};
const IDEA_STATUSES = ['nouvelle', 'projet', 'ecartee'];

const str = (v, d = '') => (typeof v === 'string' ? v : d);
const time = (iso) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || STATUS_LABELS['en-cours'];
}

export function normalizeProjects(raw) {
  const list = Array.isArray(raw?.projects) ? raw.projects : [];
  return list
    .filter((p) => p && typeof p === 'object')
    .map((p, i) => {
      const progress = Number(p.progress);
      return {
        id: str(p.id) || `projet-${i}`,
        name: str(p.name, 'Projet sans nom'),
        emoji: str(p.emoji, '📁'),
        status: STATUSES.includes(p.status) ? p.status : 'en-cours',
        step: str(p.step),
        nextAction: str(p.nextAction),
        progress: Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0,
        folder: str(p.folder),
        updatedAt: str(p.updatedAt),
        notes: str(p.notes),
        history: Array.isArray(p.history)
          ? p.history.filter((h) => h && typeof h === 'object').map((h) => ({ date: str(h.date), text: str(h.text) }))
          : [],
      };
    })
    .sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || time(b.updatedAt) - time(a.updatedAt));
}

export function normalizeToday(raw) {
  const tasks = Array.isArray(raw?.tasks) ? raw.tasks : [];
  return {
    date: typeof raw?.date === 'string' ? raw.date : null,
    tasks: tasks
      .filter((t) => t && typeof t === 'object')
      .map((t) => ({
        title: str(t.title, '(sans titre)'),
        time: typeof t.time === 'string' && t.time ? t.time : null,
        done: t.done === true,
        claude: t.claude === true,
      })),
  };
}

function stableHash(s) {
  let h = 0;
  for (let k = 0; k < s.length; k++) h = (Math.imul(31, h) + s.charCodeAt(k)) | 0;
  return (h >>> 0).toString(36);
}

function ideaId(i) {
  if (typeof i.id === 'string' && i.id) return i.id;
  if (typeof i.id === 'number' && Number.isFinite(i.id)) return String(i.id);
  return `legacy-${stableHash(`${str(i.text)}|${str(i.createdAt)}`)}`;
}

function normalizeIdea(i) {
  return {
    id: ideaId(i),
    text: str(i.text),
    createdAt: str(i.createdAt),
    status: IDEA_STATUSES.includes(i.status) ? i.status : 'nouvelle',
  };
}

export function normalizeIdeas(raw) {
  const list = Array.isArray(raw?.ideas) ? raw.ideas : [];
  return list
    .filter((i) => i && typeof i === 'object')
    .map(normalizeIdea)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt));
}

export function mergeIdeas(remote, pending) {
  const byId = new Map();
  for (const i of normalizeIdeas({ ideas: pending })) byId.set(i.id, i);
  for (const i of normalizeIdeas({ ideas: remote })) byId.set(i.id, i);
  return normalizeIdeas({ ideas: [...byId.values()] });
}

export function newIdea(text, now = new Date()) {
  const clean = String(text ?? '').trim();
  if (!clean) throw new Error('Idée vide');
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return { id: `i-${now.getTime()}-${rand}`, text: clean, createdAt: now.toISOString(), status: 'nouvelle' };
}

export function localDate(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function isStale(todayDate, now = new Date()) {
  return todayDate !== localDate(now);
}

export function formatDateFr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  // Une date seule ("2026-12-02") est lue en heure locale, pas en UTC.
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function emptyState(cache) {
  return !cache || (cache.projects === undefined && cache.today === undefined && cache.ideas === undefined);
}
