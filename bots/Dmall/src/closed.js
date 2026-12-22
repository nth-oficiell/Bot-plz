const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

// Destinataires dont les MP sont fermes (50007), par membre du panneau.
// Ils sont ignores aux DMall suivants pendant TTL_MS (30 jours par defaut).
const FILE = path.join(botconfig.dataDir(), 'dmclosed.json');
const DAY_MS = 24 * 60 * 60 * 1000;
const TTL_MS = Math.max(DAY_MS, Math.round((Number(process.env.DMALL_CLOSED_TTL_DAYS) || 30) * DAY_MS));
let cache = null; // Map<userId, Map<targetId, at>>
let dirty = false;

function load() {
  if (cache) return cache;
  cache = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const users = raw && typeof raw === 'object' && raw.users && typeof raw.users === 'object' ? raw.users : {};
    const now = Date.now();
    for (const [uid, entries] of Object.entries(users)) {
      if (!entries || typeof entries !== 'object') continue;
      const map = new Map();
      for (const [tid, at] of Object.entries(entries)) {
        const ts = Number(at) || 0;
        if (now - ts < TTL_MS) map.set(String(tid), ts);
      }
      if (map.size) cache.set(String(uid), map);
    }
  } catch {}
  return cache;
}

// Cibles encore ignorees pour ce membre.
function setOf(userId, now = Date.now()) {
  const map = load().get(String(userId));
  const out = new Set();
  if (map) for (const [id, at] of map) if (now - at < TTL_MS) out.add(id);
  return out;
}

function addMany(userId, targetIds, at = Date.now()) {
  const uid = String(userId || '');
  const list = Array.isArray(targetIds) ? targetIds : [targetIds];
  if (!uid || !list.length) return 0;
  const all = load();
  let map = all.get(uid);
  if (!map) {
    map = new Map();
    all.set(uid, map);
  }
  let added = 0;
  for (const raw of list) {
    const id = String(raw || '');
    if (!id) continue;
    const prev = map.get(id);
    if (prev === undefined || at - prev >= TTL_MS) added++;
    map.set(id, at);
  }
  if (added) dirty = true;
  return added;
}

function save() {
  if (!dirty) return;
  dirty = false;
  try {
    const now = Date.now();
    const users = {};
    for (const [uid, map] of load()) {
      const entries = {};
      for (const [id, at] of map) if (now - at < TTL_MS) entries[id] = at;
      if (Object.keys(entries).length) users[uid] = entries;
    }
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ users }));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    dirty = true;
    console.error('[dmall] sauvegarde des MP fermés impossible :', e.message);
  }
}

function count(userId, now = Date.now()) {
  return setOf(userId, now).size;
}

module.exports = { FILE, TTL_MS, setOf, addMany, save, count };
