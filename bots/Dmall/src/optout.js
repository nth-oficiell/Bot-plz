const fs = require('fs');
const path = require('path');
const { dataDir } = require('./botconfig');

const FILE = path.join(dataDir(), 'dmoptout.json');
let cache = null;

function load() {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = new Set((Array.isArray(raw) ? raw : raw?.users || []).map(String));
  } catch {
    cache = new Set();
  }
  return cache;
}

function save() {
  try {
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ users: [...load()] }));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[dmall] sauvegarde des exclusions impossible :', e.message);
  }
}

function isOptedOut(userId) {
  return load().has(String(userId));
}

function setOptedOut(userId, out) {
  const id = String(userId);
  const set = load();
  if (out) {
    if (set.has(id)) return false;
    set.add(id);
  } else {
    if (!set.has(id)) return false;
    set.delete(id);
  }
  save();
  return true;
}

function count() {
  return load().size;
}

module.exports = { isOptedOut, setOptedOut, count };
