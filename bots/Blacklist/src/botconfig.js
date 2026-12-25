const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'config.js');
let cache = {};
// Les owners ajoutés avec /owner add (data/owners.json).
function extraOwners() {
  try { const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'owners.json'), 'utf8')); return (Array.isArray(r) ? r : r.owners || []).map(String); } catch { return []; }
}
let last = -1;
let checkedAt = 0;
const CHECK_MS = 5000;

function get() {
  const now = Date.now();
  if (last !== -1 && now - checkedAt < CHECK_MS) return cache;
  checkedAt = now;
  try {
    const m = fs.statSync(FILE).mtimeMs;
    if (m !== last) {
      delete require.cache[require.resolve(FILE)];
      cache = require(FILE);
      last = m;
    }
  } catch {}
  return cache;
}

module.exports = {
  get config() {
    const c = get();
    return { prefix: c.prefix || '&', owners: [c.ownerId, ...extraOwners()].filter(Boolean), slashs: true };
  },
  dbFile() {
    const d = path.join(__dirname, '..', 'data');
    fs.mkdirSync(d, { recursive: true });
    return path.join(d, 'db.json');
  },
};
