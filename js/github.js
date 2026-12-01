// Client minimal de l'API Contents de GitHub (lecture / écriture de fichiers JSON).

export class GithubError extends Error {
  constructor(status, message) {
    super(message || `GitHub HTTP ${status}`);
    this.name = 'GithubError';
    this.status = status;
  }
}

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function decodeUtf8Base64(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function createClient({ owner, repo, token, fetchImpl = (...a) => fetch(...a) }) {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/`;
  const headers = () => ({
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  });

  async function getJson(path) {
    const res = await fetchImpl(base + path, { headers: headers(), cache: 'no-store' });
    if (res.status === 404) return { data: null, sha: null };
    if (!res.ok) throw new GithubError(res.status);
    const body = await res.json();
    const sha = body?.sha ?? null;
    // Fichier illisible (trop gros, pas du base64, JSON cassé) : on le signale
    // pour que personne n'écrive par-dessus en croyant qu'il est vide.
    if (body?.encoding !== 'base64' || typeof body.content !== 'string') {
      return { data: null, sha, invalid: true };
    }
    try {
      return { data: JSON.parse(decodeUtf8Base64(body.content)), sha };
    } catch {
      return { data: null, sha, invalid: true };
    }
  }

  // Vérifie que le dépôt existe et que le jeton y a accès.
  // GitHub répond 404 (pas 403) quand le jeton n'a pas accès à un dépôt privé.
  async function checkRepo() {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const res = await fetchImpl(url, { headers: headers(), cache: 'no-store' });
    if (!res.ok) throw new GithubError(res.status);
  }

  async function putJson(path, data, sha, message) {
    const payload = { message, content: encodeUtf8Base64(JSON.stringify(data, null, 2) + '\n') };
    if (sha) payload.sha = sha;
    const res = await fetchImpl(base + path, {
      method: 'PUT',
      headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
    if (!res.ok) throw new GithubError(res.status);
    const body = await res.json();
    return { sha: body?.content?.sha ?? null };
  }

  return { getJson, putJson, checkRepo };
}
