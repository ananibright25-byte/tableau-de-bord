// Stockage local : réglages, dernière copie des données, idées en attente d'envoi.

const KEYS = { cache: 'tdb.cache', settings: 'tdb.settings', pending: 'tdb.pending' };

export function createStore(storage = globalThis.localStorage) {
  const read = (key, fallback) => {
    try {
      const raw = storage.getItem(key);
      if (raw === null) return fallback;
      const v = JSON.parse(raw);
      return v ?? fallback;
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => storage.setItem(key, JSON.stringify(value));

  return {
    load() {
      const c = read(KEYS.cache, {});
      return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
    },
    save(cache) {
      write(KEYS.cache, cache);
    },
    getSettings() {
      const s = read(KEYS.settings, null);
      return s && s.owner && s.repo && s.token ? s : null;
    },
    setSettings(s) {
      write(KEYS.settings, { owner: String(s.owner).trim(), repo: String(s.repo).trim(), token: String(s.token).trim() });
    },
    getPending() {
      const p = read(KEYS.pending, []);
      return Array.isArray(p) ? p : [];
    },
    addPending(idea) {
      write(KEYS.pending, [...this.getPending(), idea]);
    },
    clearPending(ids) {
      const drop = new Set(ids);
      write(KEYS.pending, this.getPending().filter((i) => !drop.has(i.id)));
    },
  };
}
