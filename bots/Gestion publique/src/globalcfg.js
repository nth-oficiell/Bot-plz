const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'global.json');

const DEFAULTS = {
  prefix: null,
  color: null,
  status: { presence: 'online', type: 'Watching', text: '+help', url: 'https://twitch.tv/discord', custom: false },
  rotation: false,
  helpType: 'menu',
  homePage: true,
  blacklist: {},
  commandTop: {},
};

let db = null;

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  db = { ...structuredClone(DEFAULTS), ...db, status: { ...DEFAULTS.status, ...(db.status || {}) } };
  return db;
}

let timer = null;
function flush() {
  if (!timer) return;
  clearTimeout(timer); timer = null;
  // Bot redémarré : l'ancienne copie du module ne doit pas écraser les réglages de la nouvelle.
  const cur = require.cache[__filename];
  if (cur && cur !== module) { flushHooks.delete(flush); return; }
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(load()));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('Sauvegarde de la configuration globale impossible :', e); }
}
// Écriture regroupée : le compteur des commandes change à chaque commande. Vidée avant un arrêt ou un redémarrage.
function save() { timer ||= setTimeout(flush, 500); }

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

const get = () => load();

function set(patch) {
  Object.assign(load(), patch);
  save();
}

module.exports = { get, set, save };
