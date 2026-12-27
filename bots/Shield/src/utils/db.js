const fs = require('fs');
const path = require('path');
const MODS = require('../settings/modules');

const FILE = path.join(__dirname, '..', '..', 'data', 'db.json');
let data = {};
try {
  const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
} catch {}

let timer = null;
let dirty = false;

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  // Bot redémarré : l'ancienne copie du module ne doit pas écraser les données de la nouvelle.
  const cur = require.cache[__filename];
  if (cur && cur !== module) { flushHooks.delete(flush); return; }
  if (!dirty) return;
  dirty = false;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    // Écrit à côté puis renomme : une coupure en pleine écriture ne perd pas les réglages.
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(data));
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (e) { console.error('[shield db]', e.message); }
}

function save() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(flush, 400);
}

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

const prepared = new WeakSet();

function guild(id) {
  data.guilds ||= {};
  const g = (data.guilds[id] ||= {});
  g.logChannel ??= null;
  g.owners ||= [];
  g.perms ||= { protection: [], blacklist: [] };
  g.perms.protection ||= [];
  g.perms.blacklist ||= [];
  g.whitelist ||= {};
  g.blacklist ||= {};
  g.modules ||= {};
  // Remplit les modules par defaut une seule fois par serveur (au lieu de chaque message).
  if (!prepared.has(g.modules)) {
    for (const [k, d] of Object.entries(MODS)) {
      g.modules[k] ||= { enabled: true, count: d.count, seconds: d.seconds, punishment: { type: 'mute', duration: 600000 } };
      g.modules[k].punishment ||= { type: 'mute', duration: 600000 };
    }
    prepared.add(g.modules);
  }
  return g;
}

function systems() { data.systems ||= []; return data.systems; }

module.exports = { guild, systems, save };
