// config.js du bot, relu dès qu'il change (préfixe modifié depuis Discord ou le site).
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'config.js');
const PREFIX = require('../product.json').defaults.prefix;
let cache = {}, last = -1, checkedAt = 0;

function get() {
  const now = Date.now();
  if (last !== -1 && now - checkedAt < 5000) return cache;
  checkedAt = now;
  try {
    const m = fs.statSync(FILE).mtimeMs;
    if (m !== last) { delete require.cache[require.resolve(FILE)]; cache = require(FILE); last = m; }
  } catch {}
  return cache;
}
const prefix = () => String(get().prefix || PREFIX);
function dataDir() { const d = path.join(__dirname, '..', 'data'); fs.mkdirSync(d, { recursive: true }); return d; }

module.exports = { get, prefix, dataDir };
