const fs = require('fs');
const path = require('path');

// Historique des pseudos separe de data/db.json : garde les 25 derniers pseudos par utilisateur.
// Ecriture atomique et regroupee, pour ne pas reecrire toute la base a chaque changement de pseudo.
const file = path.join(__dirname, '..', 'data', 'prevnames.json');
const MAX_HISTORY = 25;
let names = null;
let dirty = false;
let timer = null;

function cleanList(list) {
  return (Array.isArray(list) ? list : [])
    .filter(x => x && typeof x === 'object')
    .map(x => ({ name: String(x.name ?? ''), at: Number(x.at) || 0 }))
    .slice(-MAX_HISTORY);
}

function load() {
  if (names) return names;
  names = {};
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const users = raw && typeof raw === 'object' && raw.users && typeof raw.users === 'object' ? raw.users : raw;
    for (const [id, list] of Object.entries(users || {})) {
      const clean = cleanList(list);
      if (clean.length) names[String(id)] = clean;
    }
  } catch {}
  return names;
}

function writeNow() {
  if (!dirty) return;
  dirty = false;
  if (timer) { clearTimeout(timer); timer = null; }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ users: load() }));
    fs.renameSync(tmp, file);
  } catch (e) {
    dirty = true;
    console.error('[prevnames] sauvegarde impossible :', e.message);
  }
}

function save() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(writeNow, 300);
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  writeNow();
}

process.on('exit', flush);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { flush(); process.exit(0); });
}

function get(userId) {
  return load()[String(userId ?? '')] || [];
}

function track(user) {
  if (!user?.id) return;
  const id = String(user.id);
  const all = load();
  const h = (all[id] ??= []);
  const name = String(user.username ?? user.tag ?? '');
  const last = h[h.length - 1];
  if (!last || last.name !== name) {
    h.push({ name, at: Date.now() });
    if (h.length > MAX_HISTORY) h.splice(0, h.length - MAX_HISTORY);
    save();
  }
}

function clear(userId) {
  const id = String(userId ?? '');
  const all = load();
  if (!id || !all[id]) return false;
  delete all[id];
  save();
  return true;
}

// Reprend l'ancien historique stocke dans data/db.json (data.prevnames).
function importLegacy(source) {
  if (!source || typeof source !== 'object') return 0;
  const all = load();
  let imported = 0;
  for (const [id, list] of Object.entries(source)) {
    if (Array.isArray(all[id]) && all[id].length) continue;
    const clean = cleanList(list);
    if (!clean.length) continue;
    all[String(id)] = clean;
    imported++;
  }
  if (imported) save();
  return imported;
}

module.exports = { FILE: file, MAX_HISTORY, get, track, clear, importLegacy, save, flush };
