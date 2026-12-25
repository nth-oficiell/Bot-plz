// Fichiers du dépôt GitHub, gérés depuis le site par les owners.
// Chaque changement devient un seul commit sur la branche du manager ; les bots le reçoivent avec /sync.
// Il faut un token GitHub avec « Contents : Read and write ». Le token ne sort jamais du serveur.
const Module = require('module');
const vm = require('vm');

const REPO = 'nth-oficiell/Bot-plz';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const TIMEOUT_MS = 20000;
const MAX_READ = 1024 * 1024;
const MAX_SEND = 6 * 1024 * 1024;
const MAX_FILES = 200;
const IMAGES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
// Sans ces fichiers le manager ne démarre plus.
const VITAL = new Set(['index.js', 'package.json', 'config.js', 'utils/webpanel.js', 'utils/repofiles.js']);
// Mêmes bots que ceux sans page de réglages : leurs fichiers se lisent et se suppriment, rien d'autre.
const LOCKED = [...require('./botsettings').BLOCKED].map(name => `bots/${name}/`.toLowerCase());
const isLocked = path => LOCKED.some(p => `${path}/`.toLowerCase().startsWith(p));
// Token de bot Discord, token GitHub, clé privée.
const SECRETS = /\b[MNO][\w-]{23,27}\.[\w-]{6}\.[\w-]{27,}|\bgithub_pat_\w{30,}|\bgh[pousr]_\w{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

const fail = (status, message) => Object.assign(new Error(message), { status });

async function gh(method, endpoint, body) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw fail(400, 'Aucun token GitHub : ajoute « githubToken » dans config.js, puis redémarre le manager.');
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${REPO}${endpoint}`, {
      method,
      headers: { 'User-Agent': 'glow-bots-panel', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw fail(502, 'GitHub ne répond pas. Réessaie dans un instant.');
  }
  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  if (res.status === 401) throw fail(400, 'Token GitHub refusé (expiré ou invalide) : remplace « githubToken » dans config.js.');
  if ((res.status === 403 || res.status === 429) && /rate limit/i.test(data?.message || '')) throw fail(429, 'Trop de demandes à GitHub. Réessaie dans quelques minutes.');
  if (method !== 'GET' && (res.status === 403 || res.status === 404)) throw fail(400, 'Ton token GitHub peut seulement lire. Sur GitHub, passe sa permission « Contents » sur « Read and write ».');
  if (res.status === 404) throw fail(404, 'Introuvable sur GitHub. Vérifie aussi que le token a accès au dépôt.');
  if (method === 'PATCH' && res.status === 422) throw fail(409, 'Quelqu’un vient de modifier le dépôt. Actualise la page et recommence.');
  throw fail(502, `GitHub a refusé (${res.status}).`);
}

function cleanPath(value) {
  const path = String(value || '').trim().replace(/^\/+|\/+$/g, '');
  const parts = path.split('/');
  if (!path || path.length > 300 || /[\\\u0000-\u001f\u007f]/.test(path) || parts.some(p => !p || p === '.' || p === '..' || p.toLowerCase() === '.git' || p !== p.trim())) {
    throw fail(400, 'Nom de fichier invalide.');
  }
  return path;
}

async function head() {
  const ref = await gh('GET', `/git/ref/heads/${encodeURIComponent(BRANCH)}`);
  const tree = await gh('GET', `/git/trees/${ref.object.sha}?recursive=1`);
  if (tree.truncated) throw fail(502, 'Le dépôt est trop gros pour être affiché en entier.');
  return { commit: ref.object.sha, tree: tree.sha, files: new Map(tree.tree.filter(e => e.type === 'blob').map(e => [e.path, e])) };
}

async function list() {
  const h = await head();
  return { branch: BRANCH, url: `https://github.com/${REPO}`, locked: LOCKED, files: [...h.files.values()].map(e => ({ path: e.path, size: e.size || 0 })) };
}

async function read(value) {
  const path = cleanPath(value);
  const h = await head();
  const entry = h.files.get(path);
  if (!entry) throw fail(404, 'Ce fichier n’existe plus sur GitHub.');
  const out = { path, sha: entry.sha, size: entry.size || 0, locked: isLocked(path), kind: 'other' };
  const mime = IMAGES[path.split('.').pop().toLowerCase()];
  if (out.size > (mime ? MAX_SEND : MAX_READ)) return out;
  const blob = await gh('GET', `/git/blobs/${entry.sha}`);
  const bytes = Buffer.from(blob.content, 'base64');
  if (mime) return { ...out, kind: 'image', image: `data:${mime};base64,${bytes.toString('base64')}` };
  const text = bytes.toString('utf8');
  if (bytes.includes(0) || !Buffer.from(text, 'utf8').equals(bytes)) return out;
  return { ...out, kind: 'text', text };
}

// Refuse un fichier qui empêcherait le bot de démarrer, ou qui contient un secret.
function checkText(path, text) {
  if (SECRETS.test(text)) throw fail(400, `${path} contient un token ou une clé privée. Ne mets jamais ça sur GitHub : garde-le dans config.js sur l’hébergeur.`);
  try {
    if (path.endsWith('.json')) JSON.parse(text);
    // Lit le code sans l'exécuter.
    else if (path.endsWith('.js')) new vm.Script(Module.wrap(text), { filename: path });
  } catch (e) {
    const line = /:(\d+)\n/.exec(String(e.stack || ''));
    throw fail(400, `Erreur dans ${path}${line && path.endsWith('.js') ? `, ligne ${line[1]}` : ''} : ${e.message}. Rien n’a été enregistré.`);
  }
}

// changes : { op: 'write', path, sha?, text | base64 } (sans sha, le fichier doit être nouveau, sauf replace),
//           { op: 'delete', path } (fichier ou dossier), { op: 'move' | 'copy', path, to }.
async function commit(changes, message) {
  if (!Array.isArray(changes) || !changes.length) throw fail(400, 'Aucun changement.');
  if (changes.length > MAX_FILES) throw fail(400, `${MAX_FILES} fichiers maximum à la fois.`);
  const h = await head();
  const tree = new Map(); // chemin -> entrée de l'arbre Git (sha null = supprimé)
  const put = (path, entry) => tree.set(path, { path, mode: h.files.get(path)?.mode || '100644', type: 'blob', ...entry });
  const unlocked = path => {
    if (isLocked(path)) throw fail(403, 'Les fichiers de ce bot ne se modifient pas depuis le site.');
  };
  const under = path => [...h.files.keys()].filter(p => p === path || p.startsWith(`${path}/`));
  const taken = path => h.files.has(path) || under(path).length || path.split('/').some((_, i, a) => i && h.files.has(a.slice(0, i).join('/')));
  let auto = '';

  for (const c of changes) {
    const path = cleanPath(c && c.path);
    if (c.op === 'write') {
      unlocked(path);
      const now = h.files.get(path);
      if (c.sha && (!now || now.sha !== c.sha)) throw fail(409, 'Ce fichier a changé sur GitHub depuis que tu l’as ouvert. Copie ton texte, actualise, puis recommence.');
      if (!c.sha && !(c.replace && now) && taken(path)) throw fail(409, `${path} existe déjà.`);
      const bytes = typeof c.base64 === 'string' ? Buffer.from(c.base64, 'base64') : Buffer.from(String(c.text ?? ''), 'utf8');
      if (bytes.length > MAX_SEND) throw fail(413, `${path} est trop gros (6 Mo maximum).`);
      const text = bytes.toString('utf8');
      const isText = !bytes.includes(0) && Buffer.from(text, 'utf8').equals(bytes);
      if (isText) checkText(path, text);
      if (isText && text) put(path, { content: text });
      else {
        const blob = await gh('POST', '/git/blobs', { content: bytes.toString('base64'), encoding: 'base64' });
        put(path, { sha: blob.sha });
      }
      auto = `${now ? 'Modifie' : 'Ajoute'} ${path}`;
    } else if (c.op === 'delete' || c.op === 'move' || c.op === 'copy') {
      const files = under(path);
      if (!files.length) throw fail(404, `${path} n’existe plus sur GitHub.`);
      if (c.op !== 'copy' && files.some(p => VITAL.has(p))) throw fail(400, 'Impossible : le manager a besoin de ce fichier pour démarrer.');
      const to = c.op === 'delete' ? null : cleanPath(c.to);
      if (to) {
        // Chaque fichier compte : déplacer « bots » entier emporterait les fichiers verrouillés.
        for (const p of files) { unlocked(p); unlocked(to + p.slice(path.length)); }
        if (to === path || to.startsWith(`${path}/`)) throw fail(400, 'Choisis un autre nom.');
        if (taken(to)) throw fail(409, `${to} existe déjà.`);
        for (const p of files) {
          const dest = to + p.slice(path.length);
          if (tree.get(dest)?.sha) throw fail(409, `Deux fichiers iraient au même endroit : ${dest}.`);
          const ext = dest.split('.').pop();
          if ((ext === 'js' || ext === 'json') && !p.endsWith(`.${ext}`)) {
            // Devient du code : même contrôle que pour un fichier écrit.
            const blob = await gh('GET', `/git/blobs/${h.files.get(p).sha}`);
            checkText(dest, Buffer.from(blob.content, 'base64').toString('utf8'));
          }
          put(dest, { sha: h.files.get(p).sha, mode: h.files.get(p).mode });
        }
      }
      if (c.op !== 'copy') for (const p of files) put(p, { sha: null });
      auto = c.op === 'delete' ? `Supprime ${path}` : `${c.op === 'copy' ? 'Copie' : 'Renomme'} ${path} en ${to}`;
    } else throw fail(400, 'Action inconnue.');
  }

  const title = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 150) || (changes.length > 1 ? `${{ write: 'Envoie', delete: 'Supprime', move: 'Déplace', copy: 'Copie' }[changes[0].op]} ${changes.length} éléments : ${changes.map(c => c.path.split('/').pop()).join(', ')}`.slice(0, 150) : auto);
  return push(h, tree, title);
}

async function push(h, tree, title) {
  const next = await gh('POST', '/git/trees', { base_tree: h.tree, tree: [...tree.values()] });
  if (next.sha === h.tree) return { ok: true, message: 'Rien n’a changé.', unchanged: true };
  const made = await gh('POST', '/git/commits', { message: title, tree: next.sha, parents: [h.commit] });
  // force: false : si quelqu'un a poussé entre-temps, GitHub refuse et rien n'est écrasé.
  await gh('PATCH', `/git/refs/heads/${encodeURIComponent(BRANCH)}`, { sha: made.sha, force: false });
  return { ok: true, title, commit: made.sha, message: 'Enregistré sur GitHub. Fais /sync pour mettre les bots à jour.' };
}

const SHA = /^[0-9a-f]{40}$/i;

async function history() {
  const commits = await gh('GET', `/commits?sha=${encodeURIComponent(BRANCH)}&per_page=30`);
  return { commits: commits.map(c => ({ sha: c.sha, title: String(c.commit.message || '').split('\n')[0].slice(0, 150), by: c.commit.author?.name || '', at: Date.parse(c.commit.author?.date) || 0, undo: c.parents.length === 1 })) };
}

// Remet les fichiers d'un commit comme ils étaient juste avant lui, avec un nouveau commit.
// Si un de ces fichiers a encore changé depuis, on refuse au lieu d'écraser le changement plus récent.
async function undo(value) {
  const sha = String(value || '');
  if (!SHA.test(sha)) throw fail(400, 'Changement inconnu.');
  const info = await gh('GET', `/git/commits/${sha}`);
  if (info.parents.length !== 1) throw fail(400, 'Ce changement regroupe plusieurs mises à jour : il ne s’annule pas d’ici.');
  const treeOf = async id => {
    const t = await gh('GET', `/git/trees/${id}?recursive=1`);
    if (t.truncated) throw fail(502, 'Le dépôt est trop gros pour annuler d’ici.');
    return new Map(t.tree.filter(e => e.type === 'blob').map(e => [e.path, e]));
  };
  const [h, after, before] = await Promise.all([head(), treeOf(sha), treeOf(info.parents[0].sha)]);
  const tree = new Map();
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(path), now = h.files.get(path);
    if (old?.sha === after.get(path)?.sha || old?.sha === now?.sha) continue;
    if (now?.sha !== after.get(path)?.sha) throw fail(409, `${path} a encore changé depuis. Annule d’abord le changement plus récent.`);
    if (!old && VITAL.has(path)) throw fail(400, 'Impossible : le manager a besoin de ce fichier pour démarrer.');
    tree.set(path, { path, mode: (old || now).mode, type: 'blob', sha: old ? old.sha : null });
  }
  if (!tree.size) return { ok: true, message: 'C’est déjà annulé.', unchanged: true };
  const res = await push(h, tree, `Annule : ${String(info.message || '').split('\n')[0]}`.slice(0, 150));
  return res.unchanged ? res : { ...res, message: 'Changement annulé sur GitHub. Fais /sync pour mettre les bots à jour.' };
}

module.exports = { list, read, commit, history, undo, ghGet: endpoint => gh('GET', endpoint), BRANCH, MAX_SEND };
