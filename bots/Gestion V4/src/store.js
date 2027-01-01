const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'guilds.json');
let db = null;
let dirty = false;
let timer = null;
let cost = 0; // durée de la dernière écriture, en ms

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  return db;
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!dirty) return;
  dirty = false;
  const t0 = performance.now();
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(load()));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('Sauvegarde impossible :', e); }
  cost = performance.now() - t0;
}

// Ecritures regroupees : plusieurs modifications rapprochees ne font qu'une seule ecriture disque.
function save() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(flush, Math.min(5000, Math.max(300, cost * 20))); // un gros fichier est écrit moins souvent
}

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

const peek = (guildId, key) => load()[guildId]?.[key];

function get(guildId, key, defaults) {
  const d = load();
  const g = (d[guildId] ??= {});
  let cur = g[key];
  if (!cur || typeof cur !== 'object' || Array.isArray(cur)) {
    cur = g[key] = structuredClone(defaults);
    return cur;
  }
  for (const k in defaults) {
    if (cur[k] === undefined) cur[k] = structuredClone(defaults[k]);
  }
  return cur;
}

function set(guildId, key, value) {
  const d = load();
  (d[guildId] ??= {})[key] = value;
  save();
}

// Dernière version écrite sur le disque, sans toucher aux données en mémoire.
function reread() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; }
}

const guildsWith = (key) => Object.entries(load()).filter(([, v]) => v?.[key]).map(([id]) => id);

module.exports = { peek, get, set, save, flush, reread, guildsWith };
