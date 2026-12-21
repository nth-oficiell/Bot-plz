const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'config.js');

function get() {
  let c = {};
  try {
    delete require.cache[require.resolve(FILE)];
    c = require(FILE);
  } catch {}
  return {
    ownerId: c.ownerId || '',
    subId: c.subId || '',
    token: typeof c.token === 'string' ? c.token : '',
    product: c.product || 'Manager',
    allowedProducts: Array.isArray(c.allowedProducts) ? c.allowedProducts.map(String) : [],
  };
}

function dataDir() {
  const d = path.join(__dirname, '..', 'data');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

module.exports = { get, dataDir };
