// Synchronisation : lit les 3 fichiers du dépôt privé, envoie les idées en attente.

import { normalizeProjects, normalizeToday, normalizeIdeas, mergeIdeas } from './model.js';

const RETRY_STATUSES = new Set([409, 422]);

function classify(err) {
  if (err instanceof TypeError) return 'offline';
  if ([401, 403, 404].includes(err?.status)) return 'auth';
  return 'other';
}

async function pushIdeas(client, pending, ideasFile) {
  let file = ideasFile;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (file.invalid) throw Object.assign(new Error('ideas.json illisible'), { status: 0 });
    const ideas = mergeIdeas(normalizeIdeas(file.data), pending);
    try {
      await client.putJson('ideas.json', { ideas }, file.sha, "Idées depuis l'appli");
      return ideas;
    } catch (err) {
      if (attempt === 0 && RETRY_STATUSES.has(err?.status)) {
        file = await client.getJson('ideas.json');
        continue;
      }
      throw err;
    }
  }
  throw new Error('unreachable');
}

// Une seule synchronisation à la fois : les appels simultanés (démarrage,
// retour du réseau, bouton ⟳) partagent la même exécution.
let inflight = null;

export function sync(opts) {
  if (!inflight) inflight = runSync(opts).finally(() => { inflight = null; });
  return inflight;
}

async function runSync({ client, store, now = new Date() }) {
  const previous = store.load();
  try {
    await client.checkRepo();
    const [projects, today, ideasFile] = await Promise.all([
      client.getJson('projects.json'),
      client.getJson('today.json'),
      client.getJson('ideas.json'),
    ]);

    // Un fichier illisible ne remplace jamais la dernière bonne copie locale.
    const keep = (file, key, normalize) =>
      file.invalid && previous[key] !== undefined ? previous[key] : normalize(file.data);
    const cache = {
      projects: keep(projects, 'projects', normalizeProjects),
      today: keep(today, 'today', normalizeToday),
      ideas: keep(ideasFile, 'ideas', normalizeIdeas),
      syncedAt: now.toISOString(),
    };
    const unreadable = projects.invalid || today.invalid || ideasFile.invalid;

    const pending = store.getPending();
    let pushError = null;
    if (pending.length) {
      try {
        cache.ideas = await pushIdeas(client, pending, ideasFile);
        store.clearPending(pending.map((i) => i.id));
      } catch (err) {
        pushError = err;
      }
    }

    store.save(cache);
    if (pushError) return { ok: false, error: classify(pushError), cache };
    if (unreadable) return { ok: false, error: 'other', cache };
    return { ok: true, cache };
  } catch (err) {
    return { ok: false, error: classify(err), cache: previous };
  }
}
