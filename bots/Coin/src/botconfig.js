const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'config.js');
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
  get config() {
    const c = get();
    return {
      prefix: c.prefix || '=',
      creatorID: c.creatorID || '',
      ownerId: c.ownerId || '',
      support: c.support || ''
    };
  },
  dbFile() {
    const d = path.join(__dirname, '..', 'data');
    fs.mkdirSync(d, { recursive: true });
    return path.join(d, 'coin.json');
  },
};
