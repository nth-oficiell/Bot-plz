const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

const FILE = path.join(botconfig.dataDir(), 'panel.json');
let cache = null;

function load() {
  if (cache) return cache;
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    cache = {};
    if (e.code !== 'ENOENT') try { fs.renameSync(FILE, `${FILE}.abime-${Date.now()}`); } catch {}
  }
  return cache;
}

// Reglages du panneau memorises par serveur (conserves entre les redemarrages).
function get(guildId) {
  const d = load();
  if (!d[guildId] || typeof d[guildId] !== 'object' || Array.isArray(d[guildId])) d[guildId] = {};
  return d[guildId];
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(load()));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[giveaway] réglages du panneau non sauvegardés :', e.message);
  }
}

module.exports = { get, save };
