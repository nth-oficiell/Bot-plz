const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'config.js');
let cache = {};
let last = 0;

function get() {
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
    return { prefix: c.prefix || '&', owners: [c.ownerId].filter(Boolean), slashs: true };
  },
  dbFile() {
    const d = path.join(__dirname, '..', 'data');
    fs.mkdirSync(d, { recursive: true });
    return path.join(d, 'db.json');
  },
};
