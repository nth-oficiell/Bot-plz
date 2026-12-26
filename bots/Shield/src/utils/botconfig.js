const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'config.js');
let cache = {};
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
  prefix: () => get().prefix || '&',
  botName: () => get().botName || 'Better Antiraid',
  // L'owner du bot, et ceux de data/owners.json (owners du manager, /owner add).
  systemIds: () => {
    let extra = [];
    try { const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'data', 'owners.json'), 'utf8')); extra = (Array.isArray(r) ? r : r.owners || []).map(String); } catch {}
    return [get().ownerId, ...extra].filter(Boolean).map(String);
  },
};
