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
  const c = cache || {};
  return {
    prefix: typeof c.prefix === 'string' && c.prefix.length ? c.prefix : '.',
    ownerId: c.ownerId || '',
    subId: c.subId || '',
    token: typeof c.token === 'string' ? c.token : '',
    product: c.product || 'Dmall',
  };
}

function dataDir() {
  const d = path.join(__dirname, '..', 'data');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

module.exports = { get, dataDir };
