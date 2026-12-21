const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

// Membres deja contactes avec succes par chaque membre (cle = id Discord du membre du panel).
// Sert a l'option « Nouveaux membres seulement » : on ne renvoie pas aux membres deja contactes.
const FILE = path.join(botconfig.dataDir(), 'contacted.json');
let cache = null; // Map<userId, Set<targetId>>

function load() {
  if (cache) return cache;
  cache = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const users = raw && typeof raw === 'object' && raw.users && typeof raw.users === 'object' ? raw.users : {};
    for (const [uid, list] of Object.entries(users)) {
      if (!Array.isArray(list)) continue;
      const set = new Set(list.map(String).filter(Boolean));
      if (set.size) cache.set(String(uid), set);
    }
  } catch {}
  return cache;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const users = {};
    for (const [uid, set] of load()) {
      if (set.size) users[uid] = [...set];
    }
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ users }));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[dmall] sauvegarde des membres contactés impossible :', e.message);
  }
}

function get(userId) {
  const set = load().get(String(userId));
  return new Set(set || []);
}

function has(userId, targetId) {
  const set = load().get(String(userId));
  return !!set && set.has(String(targetId));
}

function addMany(userId, targetIds) {
  const uid = String(userId);
  const set = load().get(uid) || new Set();
  let added = 0;
  for (const raw of Array.isArray(targetIds) ? targetIds : []) {
    const id = String(raw || '');
    if (!id || set.has(id)) continue;
    set.add(id);
    added++;
  }
  if (added) {
    load().set(uid, set);
    save();
  }
  return added;
}

function count(userId) {
  const set = load().get(String(userId));
  return set ? set.size : 0;
}

module.exports = { FILE, get, has, addMany, count };
