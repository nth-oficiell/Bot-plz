const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'config.js');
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
  prefix: () => get().prefix || '&',
  botName: () => get().botName || 'Better Antiraid',
  systemIds: () => [get().ownerId].filter(Boolean),
};
