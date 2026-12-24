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
  // Port public fourni par l'hebergeur (Pterodactyl/KataBump : SERVER_PORT, autres : PORT).
  const envPort = Number(process.env.SERVER_PORT || process.env.PORT || 0) || 0;
  return {
    token: c.token || process.env.BOT_TOKEN || '',
    ownerId: c.ownerId || '',
    subId: c.subId || '',
    clientId: c.clientId || process.env.CLIENT_ID || '',
    clientSecret: c.clientSecret || process.env.CLIENT_SECRET || '',
    redirectUri: c.redirectUri || process.env.REDIRECT_URI || '',
    relayUrl: c.relayUrl || process.env.RELAY_URL || '',
    verifyRoleId: String(c.verifyRoleId || ''),
    publicUrl: c.publicUrl || process.env.PUBLIC_URL || '',
    port: Number(c.port || envPort || 20280),
    platformPort: envPort > 0 && envPort <= 65535 ? Math.floor(envPort) : 0,
    tlsCert: c.tlsCert || process.env.TLS_CERT || '',
    tlsKey: c.tlsKey || process.env.TLS_KEY || '',
  };
}

function dataDir() {
  const d = path.join(__dirname, '..', 'data');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

module.exports = { get, dataDir };
