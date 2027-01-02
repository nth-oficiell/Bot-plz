const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'guilds.json');
let db = null;

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  return db;
}

let dirty = false, timer = null, cost = 0;
function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  // Bot redémarré : une minuterie de l'ancienne copie du module ne doit pas écraser les données de la nouvelle.
  const cur = require.cache[__filename];
  if (cur && cur !== module) { flushHooks.delete(flush); return; }
  if (!dirty) return;
  dirty = false;
  const t0 = performance.now();
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(load()));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('Sauvegarde impossible :', e); }
  cost = performance.now() - t0;
}

// Écritures regroupées : chaque message change des données, et tout réécrire à chaque fois figeait tous les bots.
// Plus le fichier est long à écrire, plus on espace (5 % du temps au plus, 5 s au plus).
function save() {
  dirty = true;
  if (!timer) timer = setTimeout(flush, Math.min(5000, Math.max(300, cost * 20)));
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
  // Toujours le même objet : une valeur changée après une attente (await) ne doit pas se perdre.
  const cur = (g[key] ??= {});
  // Seules les valeurs qui manquent sont copiées : cette fonction est appelée à chaque message.
  for (const k in defaults) if (!(k in cur)) cur[k] = structuredClone(defaults[k]);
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
