// Un fichier JSON de data/, gardé en mémoire : open('tribunal.json', () => ({ … valeurs d'un serveur neuf })).
// get(id) rend toujours le même objet : on le change, puis save().
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./botconfig');

const open$ = new Map();
function open(name, fresh = () => ({})) {
  if (open$.has(name)) return open$.get(name);
  const file = path.join(dataDir(), name), ready = new WeakSet();
  let db = null, timer = null;
  const load = () => {
    if (db) return db;
    try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
      // Un fichier abîmé est mis de côté, jamais écrasé.
      if (e.code !== 'ENOENT') { console.error(`[données] ${name} illisible :`, e.message); try { fs.copyFileSync(file, `${file}.illisible-${Date.now()}`); } catch {} }
    }
    if (!db || typeof db !== 'object' || Array.isArray(db)) db = {};
    return db;
  };
  const write = () => {
    clearTimeout(timer); timer = null;
    try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(load())); fs.renameSync(`${file}.tmp`, file); } catch (e) { console.error(`[données] ${name}`, e.message); }
  };
  const s = {
    get(id) {
      const all = load(), g = (all[id] ||= fresh());
      if (!ready.has(g)) { for (const [k, v] of Object.entries(fresh())) g[k] ??= v; ready.add(g); }
      return g;
    },
    all: load,
    drop(id) { delete load()[id]; s.save(); },
    save() { if (!timer) { timer = setTimeout(write, 400); timer.unref?.(); } },
    flush() { if (timer) write(); },
  };
  open$.set(name, s);
  return s;
}

// Avant un arrêt ou un redémarrage : ce qui attend encore est écrit tout de suite.
function flush() {
  const cur = require.cache[__filename];
  if (cur && cur !== module) { hooks.delete(flush); return; }
  for (const s of open$.values()) s.flush();
}
const hooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
hooks.add(flush);

module.exports = { open };
