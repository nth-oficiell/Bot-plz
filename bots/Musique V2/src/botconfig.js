const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'config.js');
let cache = {};
let last = -1;
let checkedAt = 0;
const CHECK_MS = 5000;

function get() {
  const now = Date.now();
  if (last === -1 || now - checkedAt >= CHECK_MS) {
    checkedAt = now;
    try {
      const m = fs.statSync(FILE).mtimeMs;
      if (m !== last) {
        delete require.cache[require.resolve(FILE)];
        cache = require(FILE);
        last = m;
      }
    } catch {}
  }
  const c = cache || {};
  return {
    prefix: typeof c.prefix === 'string' && c.prefix.length ? c.prefix : '+',
    lavalinkHost: typeof c.lavalinkHost === 'string' ? c.lavalinkHost.trim() : '',
    lavalinkPort: Number(c.lavalinkPort) || 2333,
    lavalinkPassword: typeof c.lavalinkPassword === 'string' ? c.lavalinkPassword : '',
    lavalinkSecure: c.lavalinkSecure === true || c.lavalinkSecure === 'true',
    defaultVolume: Math.min(100, Math.max(1, Number(c.defaultVolume) || 100)),
    idleMinutes: Math.min(120, Math.max(1, Number(c.idleMinutes) || 2)),
    ownerId: c.ownerId || '',
    subId: c.subId || '',
    product: c.product || 'Musique',
  };
}

module.exports = { get };
