const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const vm = require('vm');
// Installation neuve : le dossier ne contient que index.js (pas encore de utils ni de config).
// On telecharge alors tout le depot GitHub ici, puis le manager demarre normalement.
if (require.main === module && process.env.MANAGER_CHILD !== '1'
  && ['config.js', 'utils/supervisor.js', 'utils/errorlog.js', 'commands'].some(f => !fs.existsSync(path.join(__dirname, f)))) {
  bootstrapFromGithub().then(
    () => require('./utils/supervisor').runSupervisor(__filename),
    e => { console.error('[github] Téléchargement complet impossible :', e.message); process.exit(1); }
  );
  return;
}
// Processus lancé par l'hébergeur : il relance seulement le manager. Rien d'autre n'est chargé ici, ça coûtait du temps et de la mémoire.
if (require.main === module && process.env.MANAGER_CHILD !== '1') {
  require('./utils/supervisor').runSupervisor(__filename);
  return;
}
// Node garde le code déjà préparé d'un démarrage à l'autre (Node 22.8 ou plus récent).
if (require.main === module) { try { require('module').enableCompileCache?.(path.join(__dirname, 'node_modules', '.cache', 'glow')); } catch {} }
// Une sauvegarde à remettre s'applique ici, avant la lecture de config.js et de la base.
if (require.main === module) require('./utils/backups').applyPending();
const config = require('./config');
const errorlog = require('./utils/errorlog');

const ROOT = __dirname;

// Depot GitHub prive : le manager a besoin d'un token GitHub (lecture seule) pour telecharger le code.
// Ordre : variable d'environnement GITHUB_TOKEN, puis githubToken dans config.js, puis GITHUB_TOKEN=... dans un fichier .env.
// Le token est recopie dans process.env pour le processus du manager et le journal GitHub (utils/githublog.js).
function loadGithubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  let token = String(config.githubToken || '').trim();
  if (!token) {
    try {
      const line = fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/).find(l => /^\s*GITHUB_TOKEN\s*=/.test(l));
      if (line) token = line.split('=').slice(1).join('=').trim().replace(/^['"]|['"]$/g, '');
    } catch {}
  }
  if (token) process.env.GITHUB_TOKEN = token;
  return token;
}
loadGithubToken();
const GITHUB_OWNER = 'nth-oficiell';
const GITHUB_REPO = 'Bot-plz';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const SYNC_STATE_FILE = path.join(ROOT, '.github-sync.json');
const SYNC_USER_AGENT = 'Bot-plz-auto-sync';
const SYNC_TIMEOUT_MS = 15000;

const log = (...args) => console.log('[sync]', ...args);
const warn = (...args) => console.warn('[sync]', ...args);
const shortSha = sha => String(sha || '').slice(0, 7);
const MANAGER_PID_FILE = path.join(ROOT, 'data', 'manager.pid');

const MANAGER_ENTRY = path.resolve(ROOT, 'index.js');

function pidAlive(pid) {
  if (!pid) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
  } catch (e) {
    // EPERM signifie que le processus existe mais n'est pas accessible.
    if (e.code !== 'EPERM') return false;
    return true;
  }
  // Windows n'expose pas /proc. L'appel process.kill(..., 0) suffit donc
  // a confirmer que le PID est actif.
  if (process.platform === 'win32') return true;
  // Apres un redemarrage du conteneur, un ancien PID peut etre reutilise par un autre processus
  // (superviseur, bot, shell...) : on verifie que c'est bien un worker du manager
  // (meme fichier d'entree index.js ET variable MANAGER_CHILD=1) quand /proc est lisible.
  try {
    const args = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
    const entry = args.slice(1).find(a => /(^|[\\/])index\.js$/.test(a));
    if (!entry) return false;
    const full = path.resolve(ROOT, entry);
    if (full !== MANAGER_ENTRY && path.resolve(entry) !== MANAGER_ENTRY) return false;
    const env = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
    return env.includes('MANAGER_CHILD=1');
  } catch {
    // Si /proc est temporairement indisponible, ne pas supprimer un verrou
    // dont on vient de confirmer que le processus existe.
    return true;
  }
}

// Verrou d'instance : un seul manager tourne a la fois (relais de /sync ou relance de l'hebergeur).
function acquireManagerLock() {
  try { fs.mkdirSync(path.dirname(MANAGER_PID_FILE), { recursive: true }); } catch {}
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const fd = fs.openSync(MANAGER_PID_FILE, 'wx');
      try { fs.writeFileSync(fd, String(process.pid)); } finally { fs.closeSync(fd); }
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') return true; // disque non inscriptible : ne pas bloquer le demarrage
      let pid = 0;
      let age = 0;
      try {
        pid = Number(fs.readFileSync(MANAGER_PID_FILE, 'utf8').trim()) || 0;
        age = Date.now() - fs.statSync(MANAGER_PID_FILE).mtimeMs;
      } catch { continue; }
      if (pid && pid !== process.pid && pidAlive(pid)) return false;
      if (!pid && age < 3000) {
        // Un autre processus vient de creer le fichier et n'a pas encore ecrit son PID.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
        continue;
      }
      try { fs.unlinkSync(MANAGER_PID_FILE); } catch {}
    }
  }
  return false;
}

function releaseManagerLock() {
  try {
    if (fs.readFileSync(MANAGER_PID_FILE, 'utf8').trim() === String(process.pid)) fs.unlinkSync(MANAGER_PID_FILE);
  } catch {}
}

function apiUrl(endpoint) {
  return `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}${endpoint}`;
}

function rawUrl(commitSha, rel) {
  const encoded = rel.split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${commitSha}/${encoded}`;
}

// Contenu brut d'un fichier via l'API GitHub (necessite GITHUB_TOKEN pour un depot prive).
function blobUrl(sha) {
  return apiUrl(`/git/blobs/${encodeURIComponent(String(sha || ''))}`);
}

function apiHeaders() {
  const headers = {
    'User-Agent': SYNC_USER_AGENT,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

function request(url, headers = {}, redirects = 5, timeout = SYNC_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = https.get(parsed, { headers }, res => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
        res.resume();
        const next = new URL(res.headers.location, parsed);
        const nextHeaders = next.hostname === parsed.hostname
          ? headers
          : { 'User-Agent': headers['User-Agent'] || SYNC_USER_AGENT };
        request(next.toString(), nextHeaders, redirects - 1, timeout).then(resolve, reject);
        return;
      }
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        if (status < 200 || status >= 300) {
          let detail = body.toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 200);
          try {
            const parsedBody = JSON.parse(body.toString('utf8'));
            if (parsedBody && parsedBody.message) detail = parsedBody.message;
          } catch {}
          const err = new Error(`HTTP ${status}${detail ? ` (${detail})` : ''}`);
          err.status = status;
          reject(err);
          return;
        }
        resolve(body);
      });
    });
    req.on('error', reject);
    req.setTimeout(timeout, () => req.destroy(new Error('Delai depasse')));
  });
}

function gitBlobSha(buffer) {
  return crypto.createHash('sha1')
    .update(`blob ${buffer.length}\0`)
    .update(buffer)
    .digest('hex');
}

function buyerFolder() {
  const raw = String(config.buyerFolder || 'Buyer').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return raw || 'Buyer';
}

function isProtected(rel, buyer) {
  if (typeof rel !== 'string' || !rel || rel.startsWith('/') || rel.includes('\\')) return true;
  const parts = rel.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) return true;
  const first = parts[0];
  if (first === 'data' || first === 'Buyer' || first === 'node_modules' || first === '.git' || first === '.npm' || first === '.tmp') return true;
  if (first === '.env' || first === '.github-sync.json') return true;
  if (rel === buyer || rel.startsWith(`${buyer}/`)) return true;
  if (parts.some(part => part === 'data' || part === 'node_modules' || part === '.git' || part === '.env')) return true;
  const base = parts[parts.length - 1];
  if (/^archive-.*\.tar\.gz$/i.test(base)) return true;
  return false;
}

function resolveLocal(rel) {
  const abs = path.resolve(ROOT, ...rel.split('/'));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  return abs;
}

function writeAtomic(abs, data) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.sync-tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, abs);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

function parseConfigModule(buffer) {
  const module = { exports: {} };
  vm.runInNewContext(buffer.toString('utf8'), { module, exports: module.exports }, { timeout: 1000 });
  if (!module.exports || typeof module.exports !== 'object' || Array.isArray(module.exports)) throw new Error('config invalide');
  return module.exports;
}

function mergeConfigBuffer(localBuffer, remoteBuffer) {
  let local;
  let remote;
  try {
    local = parseConfigModule(localBuffer);
    remote = parseConfigModule(remoteBuffer);
  } catch {
    return localBuffer;
  }
  const merged = { ...remote, ...local };
  // La marque affichee suit toujours celle du depot, meme si l'installation locale a encore l'ancienne valeur.
  if (typeof remote.brand === 'string' && remote.brand) merged.brand = remote.brand;
  const remotePrices = remote.prices && typeof remote.prices === 'object' ? remote.prices : {};
  const localPrices = local.prices && typeof local.prices === 'object' ? local.prices : {};
  merged.prices = { ...remotePrices, ...localPrices };
  const remoteChannels = remote.channels && typeof remote.channels === 'object' ? remote.channels : {};
  const localChannels = local.channels && typeof local.channels === 'object' ? local.channels : {};
  if (Object.keys(remoteChannels).length || Object.keys(localChannels).length) {
    merged.channels = { ...remoteChannels, ...localChannels };
  }
  // Salon des achats vide sur le serveur : reprendre celui du depot (les autres salons vides restent desactives volontairement).
  if (merged.channels && remoteChannels.paiement && !localChannels.paiement) merged.channels.paiement = remoteChannels.paiement;
  // Moyens de paiement : garder ceux du serveur, mais reprendre le lien du depot quand le serveur n'en a pas.
  if (Array.isArray(local.paymentMethods) && Array.isArray(remote.paymentMethods)) {
    merged.paymentMethods = local.paymentMethods.map(m => {
      const r = remote.paymentMethods.find(x => x && m && x.id === m.id);
      return r && r.link && !m.link ? { ...m, link: r.link } : m;
    });
  }
  if (JSON.stringify(merged) === JSON.stringify(local)) return localBuffer;
  return Buffer.from(`module.exports = ${JSON.stringify(merged, null, 2)};\n`, 'utf8');
}

function removeLocal(rel) {
  const abs = resolveLocal(rel);
  if (!abs) return false;
  try {
    fs.unlinkSync(abs);
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
  let dir = path.dirname(abs);
  while (dir !== ROOT && dir.startsWith(ROOT + path.sep)) {
    try {
      if (fs.readdirSync(dir).length > 0) break;
      fs.rmdirSync(dir);
    } catch {
      break;
    }
    dir = path.dirname(dir);
  }
  return true;
}

function readState() {
  try {
    const state = JSON.parse(fs.readFileSync(SYNC_STATE_FILE, 'utf8'));
    if (state && typeof state.commitSha === 'string' && state.files && typeof state.files === 'object') return state;
  } catch {}
  return null;
}

function saveState(state) {
  writeAtomic(SYNC_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function syncFromGithub(options = {}) {
  const progress = message => {
    if (typeof options?.onProgress !== 'function') return;
    try { options.onProgress(message); } catch {}
  };
  const buyer = buyerFolder();
  const summary = { commitSha: null, updated: [], removed: [], failed: [], upToDate: false };

  progress('Vérification de la dernière version sur GitHub...');
  let commitSha;
  let commitMeta = null;
  try {
    const ref = JSON.parse((await request(apiUrl(`/branches/${encodeURIComponent(GITHUB_BRANCH)}`), apiHeaders(), 5, options.timeout)).toString('utf8'));
    commitSha = ref && ref.commit && ref.commit.sha;
    if (typeof commitSha !== 'string' || !/^[0-9a-f]{40}$/i.test(commitSha)) throw new Error('reponse GitHub invalide');
    commitMeta = {
      message: String(ref.commit?.commit?.message || '').split('\n')[0].slice(0, 200),
      author: String(ref.commit?.commit?.author?.name || ref.commit?.author?.login || '').slice(0, 80)
    };
  } catch (e) {
    const rateLimited = e.status === 403 && /rate limit/i.test(e.message);
    if (rateLimited) {
      warn('Limite de requetes GitHub atteinte (60 par heure sans token) : un githubToken dans config.js la monte a 5000 par heure.');
    } else if ((e.status === 404 || e.status === 401 || e.status === 403) && !process.env.GITHUB_TOKEN) {
      warn('Le depot GitHub est prive (ou introuvable) : ajoute un token GitHub dans config.js (githubToken) ou dans .env (GITHUB_TOKEN=...) pour que la synchronisation marche.');
    } else if (e.status === 401) {
      warn('Token GitHub refuse (expire ou invalide) : remplace githubToken dans config.js.');
    }
    warn(`Verification GitHub impossible (${e.message}). Demarrage avec les fichiers locaux.`);
    summary.error = e.message;
    return summary;
  }
  summary.commitSha = commitSha;
  summary.commit = commitMeta;
  progress(`Version GitHub ${shortSha(commitSha)} récupérée, analyse des fichiers...`);

  const state = readState();
  const stateMatches = !!(state && state.commitSha === commitSha && state.branch === GITHUB_BRANCH && state.files);
  let treeSha = stateMatches ? (state.treeSha || null) : null;
  let files;
  let truncated = false;

  if (stateMatches) {
    files = {};
    for (const [rel, sha] of Object.entries(state.files)) {
      if (typeof sha === 'string' && !isProtected(rel, buyer)) files[rel] = sha;
    }
  } else {
    let tree;
    try {
      tree = JSON.parse((await request(apiUrl(`/git/trees/${commitSha}?recursive=1`), apiHeaders())).toString('utf8'));
    } catch (e) {
      warn(`Liste des fichiers GitHub impossible (${e.message}). Demarrage avec les fichiers locaux.`);
      summary.error = e.message;
      return summary;
    }
    if (!tree || !Array.isArray(tree.tree)) {
      warn('Reponse GitHub invalide. Demarrage avec les fichiers locaux.');
      summary.error = 'reponse GitHub invalide';
      return summary;
    }
    truncated = !!tree.truncated;
    if (truncated) warn('Liste GitHub tronquee : seuls les fichiers listes seront synchronises.');
    treeSha = tree.sha || null;
    files = {};
    for (const entry of tree.tree) {
      if (!entry || entry.type !== 'blob' || typeof entry.path !== 'string' || typeof entry.sha !== 'string') continue;
      if (isProtected(entry.path, buyer)) continue;
      files[entry.path] = entry.sha;
    }
  }

  progress('Comparaison des fichiers locaux avec GitHub...');
  const downloads = [];
  for (const [rel, sha] of Object.entries(files)) {
    const abs = resolveLocal(rel);
    if (!abs) continue;
    let localSha = null;
    try { localSha = gitBlobSha(fs.readFileSync(abs)); } catch {}
    if (localSha !== sha) downloads.push({ rel, sha });
  }

  if (downloads.length) progress(`Téléchargement de ${downloads.length} fichier(s) depuis GitHub...`);
  else progress('Aucun fichier à télécharger.');
  let doneDownloads = 0;
  const tick = () => {
    doneDownloads++;
    if (downloads.length) progress(`Téléchargement des fichiers... ${doneDownloads}/${downloads.length}`);
  };
  const results = await runPool(downloads, 16, async ({ rel, sha }) => {
    try {
      const abs = resolveLocal(rel);
      if (!abs) throw new Error('chemin invalide');
      // Depot prive : telechargement authentifie via l'API GitHub (blob brut) quand GITHUB_TOKEN est defini.
      const body = process.env.GITHUB_TOKEN
        ? await request(blobUrl(sha), { ...apiHeaders(), Accept: 'application/vnd.github.raw' })
        : await request(rawUrl(commitSha, rel), { 'User-Agent': SYNC_USER_AGENT });
      if (rel === 'config.js' && fs.existsSync(abs)) {
        const local = fs.readFileSync(abs);
        const merged = mergeConfigBuffer(local, body);
        const unchanged = merged.equals(local);
        if (!unchanged) writeAtomic(abs, merged);
        tick();
        return { ok: true, rel, unchanged };
      }
      if (gitBlobSha(body) !== sha) throw new Error('contenu different du commit GitHub');
      writeAtomic(abs, body);
      tick();
      return { ok: true, rel };
    } catch (e) {
      tick();
      return { ok: false, rel, error: e.message };
    }
  });

  for (const result of results) {
    if (result.ok) {
      if (!result.unchanged) summary.updated.push(result.rel);
    } else {
      summary.failed.push(result);
    }
  }

  if (summary.updated.length) {
    const shown = summary.updated.slice(0, 8).join(', ');
    const more = summary.updated.length > 8 ? ` +${summary.updated.length - 8}` : '';
    log(`${summary.updated.length} fichier(s) telecharge(s) depuis GitHub : ${shown}${more}`);
  }

  if (summary.failed.length) {
    const names = summary.failed.slice(0, 5).map(f => f.rel).join(', ');
    warn(`${summary.failed.length} fichier(s) non mis a jour (${names}) : ${summary.failed[0].error}. Nouvel essai au prochain demarrage.`);
    return summary;
  }

  if (!stateMatches && state && state.files) {
    progress('Suppression des fichiers retirés de GitHub...');
    for (const rel of Object.keys(state.files)) {
      if (isProtected(rel, buyer) || files[rel]) continue;
      try {
        if (removeLocal(rel)) summary.removed.push(rel);
      } catch (e) {
        warn(`Suppression impossible de ${rel} : ${e.message}`);
      }
    }
    if (summary.removed.length) {
      const shown = summary.removed.slice(0, 8).join(', ');
      const more = summary.removed.length > 8 ? ` +${summary.removed.length - 8}` : '';
      log(`${summary.removed.length} fichier(s) supprime(s) sur GitHub, retires localement : ${shown}${more}`);
    }
  }

  if (!truncated) {
    progress('Enregistrement de la synchronisation...');
    saveState({
      repo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      branch: GITHUB_BRANCH,
      commitSha,
      treeSha,
      files
    });
  }

  summary.upToDate = summary.updated.length === 0 && summary.removed.length === 0;
  if (summary.upToDate) log(`A jour (${shortSha(commitSha)}).`);
  else log(`Synchronisation terminee (${shortSha(commitSha)}).`);
  return summary;
}

// Dossiers de travail du manager (données, sauvegardes, copies des bots) : créés au démarrage s'ils manquent.
function ensureFolders() {
  const dirs = [
    path.join(ROOT, 'data'),
    path.join(ROOT, 'data', 'sauvegardes'),
    path.join(ROOT, buyerFolder()),
  ];
  for (const d of dirs) {
    try { fs.mkdirSync(d, { recursive: true }); } catch (e) { warn(`Dossier ${path.relative(ROOT, d)} non créé : ${e.message}`); }
  }
  return dirs;
}

// Installation neuve (seul index.js est present) : telecharge tous les fichiers du depot GitHub
// dans le dossier. `options.fetch(url, headers)` et `options.root` servent aux essais.
async function bootstrapFromGithub(options = {}) {
  const root = path.resolve(options.root || __dirname);
  const owner = options.owner || 'nth-oficiell';
  const repo = options.repo || 'Bot-plz';
  const branch = options.branch || process.env.GITHUB_BRANCH || 'main';
  const token = options.token !== undefined ? options.token : (process.env.GITHUB_TOKEN || '');
  const timeout = options.timeout || 60000;
  const say = typeof options.log === 'function' ? options.log : (...a) => console.log('[github]', ...a);
  const fetchBuffer = options.fetch || ((url, headers) => request(url, headers, 5, timeout));
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const headers = {
    'User-Agent': 'Bot-plz-auto-sync',
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
  const json = async url => JSON.parse((await fetchBuffer(url, headers)).toString('utf8'));
  say('Dossier incomplet : téléchargement de tout le dépôt GitHub...');
  let ref;
  try {
    ref = await json(`${api}/branches/${encodeURIComponent(branch)}`);
  } catch (e) {
    if (!token && [401, 403, 404].includes(e.status)) throw new Error('dépôt privé : ajoute GITHUB_TOKEN dans les variables d\'environnement');
    throw e;
  }
  const commitSha = ref?.commit?.sha;
  if (typeof commitSha !== 'string' || !/^[0-9a-f]{40}$/i.test(commitSha)) throw new Error('réponse GitHub invalide');
  const tree = await json(`${api}/git/trees/${commitSha}?recursive=1`);
  if (!tree || !Array.isArray(tree.tree)) throw new Error('réponse GitHub invalide');
  if (tree.truncated) throw new Error('liste GitHub tronquée');
  const files = {};
  for (const entry of tree.tree) {
    if (!entry || entry.type !== 'blob' || typeof entry.path !== 'string' || typeof entry.sha !== 'string') continue;
    if (isProtected(entry.path, 'Buyer')) continue;
    files[entry.path] = entry.sha;
  }
  const rels = Object.keys(files);
  say(`${rels.length} fichier(s) à télécharger...`);
  const updated = [], failed = [];
  const worker = async () => {
    while (rels.length) {
      const rel = rels.shift();
      try {
        const abs = path.resolve(root, ...rel.split('/'));
        if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('chemin invalide');
        let local = null;
        try { local = gitBlobSha(fs.readFileSync(abs)); } catch {}
        if (local === files[rel]) continue;
        const url = token
          ? `${api}/git/blobs/${encodeURIComponent(files[rel])}`
          : `https://raw.githubusercontent.com/${owner}/${repo}/${commitSha}/${rel.split('/').map(encodeURIComponent).join('/')}`;
        const body = await fetchBuffer(url, token ? { ...headers, Accept: 'application/vnd.github.raw' } : { 'User-Agent': headers['User-Agent'] });
        if (gitBlobSha(body) !== files[rel]) throw new Error('contenu différent du commit GitHub');
        writeAtomic(abs, body);
        updated.push(rel);
      } catch (e) {
        failed.push({ rel, error: e.message });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(16, rels.length) }, worker));
  if (failed.length) throw new Error(`${failed.length} fichier(s) non téléchargé(s) (${failed[0].rel} : ${failed[0].error})`);
  writeAtomic(path.join(root, '.github-sync.json'), `${JSON.stringify({ repo: `${owner}/${repo}`, branch, commitSha, treeSha: tree.sha || null, files }, null, 2)}\n`);
  say(`Dépôt téléchargé (${updated.length} fichier(s), commit ${commitSha.slice(0, 7)}).`);
  return { commitSha, updated, failed };
}

async function main() {
  ensureFolders();
  if (!acquireManagerLock()) {
    console.log('Un autre manager tourne deja (data/manager.pid). Arret de ce processus.');
    process.exit(0);
  }
  process.on('exit', releaseManagerLock);
  // Après un /sync, le code vient d'être téléchargé : inutile de reposer la question à GitHub.
  // GitHub en panne : 6 secondes d'attente au plus, puis les fichiers déjà là.
  const relance = require('./utils/relance').take();
  const startupSync = relance?.commitSha ? null : await syncFromGithub({ timeout: 6000 });
  // Un module ajoute dans package.json s'installe tout seul, avant de charger la suite.
  await require('./utils/deps').ensure();
  // La fusion de config.js a pu ajouter des prix ou le salon GitHub : on vide le cache avant de charger la suite.
  try { delete require.cache[require.resolve('./config')]; } catch {}
  // Journal GitHub : le resultat du pull de demarrage est envoye des que le client Discord est pret.
  try { require('./utils/githublog').setPendingSync(startupSync); } catch (e) { console.warn('[githublog]', e.message); }

  const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
  const op = require('./utils/op');

  // Retire Message Content si l'application ne l'autorise pas (evite le refus 4014 au login).
  const asked = op.adaptIntents(config.token, [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.DirectMessages, GatewayIntentBits.MessageContent
  ], { fresh: true });

  process.on('unhandledRejection', e => { console.error(e); errorlog.record(null, e, 'manager'); });
  process.on('uncaughtException', e => { console.error(e); errorlog.record(null, e, 'manager'); process.exit(1); });
  // La surveillance d'abord : elle garde les lignes de la console pour le site.
  require('./utils/monitor');

  const intents = await asked;
  const client = new Client({
    intents,
    partials: [Partials.Channel, Partials.Message],
    ...require('./utils/memory').options()
  });
  require('./utils/memory').track(client);
  require('./utils/images').attach(client);
  client.commands = new Collection();

  for (const f of fs.readdirSync(path.join(__dirname, 'commands')).filter(f => f.endsWith('.js'))) {
    const c = require(`./commands/${f}`);
    client.commands.set(c.data.name, c);
  }
  for (const f of fs.readdirSync(path.join(__dirname, 'events')).filter(f => f.endsWith('.js'))) {
    const e = require(`./events/${f}`);
    client[e.once ? 'once' : 'on'](e.name, (...a) => e.execute(...a, client));
  }

  // Le panneau web démarre avant les bots : sur un hébergeur qui ne donne qu'un port public
  // (SERVER_PORT), il le prend le premier et les callbacks OAuth2 Restore passent par lui.
  try { await require('./utils/webpanel').start(client); } catch (e) { console.error('[web]', e.message); }
  // Les bots clients démarrent maintenant, pendant que le manager se connecte de son côté.
  require('./utils/runner').startAll().catch(e => console.error('[bots]', e));

  client.on('error', e => { console.error('[manager]', e); errorlog.record(null, e, 'client'); });
  client.login(config.token);
}

if (require.main === module) {
  // Worker : le manager lui-meme (bots, commandes, connexion Discord).
  main().catch(e => {
    console.error(e);
    errorlog.record(null, e, 'demarrage');
    process.exit(1);
  });
}

module.exports = { syncFromGithub, bootstrapFromGithub, mergeConfigBuffer, isProtected, acquireManagerLock, releaseManagerLock, pidAlive, ensureFolders };
