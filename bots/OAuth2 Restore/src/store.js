const fs = require('fs');
const path = require('path');
const { dataDir } = require('./botconfig');

const FILE = path.join(dataDir(), 'members.json');
let cache = null;
let dirty = false;
let timer = null;

function load() {
  if (cache) return cache;
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = d && typeof d === 'object' ? d : {};
  } catch (e) {
    // La prochaine écriture effacerait tous les membres : on garde une copie du fichier illisible.
    if (e.code !== 'ENOENT') {
      console.error('[oauth2-restore] membres illisibles, copie gardée :', e.message);
      try { fs.renameSync(FILE, `${FILE}.abime-${Date.now()}`); } catch {}
    }
    cache = {};
  }
  return cache;
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!dirty || !cache) return;
  dirty = false;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(cache));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[oauth2-restore]', e.message);
  }
}

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

function save(d) {
  if (d) cache = d;
  dirty = true;
  if (timer) return;
  timer = setTimeout(flush, 300);
}

const all = () => Object.values(load());
const count = () => Object.keys(load()).length;
const get = id => load()[String(id)] || null;

function saveMember(id, username, tok) {
  const d = load();
  const key = String(id);
  const prev = d[key];
  d[key] = {
    user_id: key,
    username: username || prev?.username || '',
    access_token: tok.access_token,
    // Discord ne renvoie pas toujours un nouveau refresh_token : on garde l'ancien.
    refresh_token: tok.refresh_token || prev?.refresh_token || '',
    expires_at: Math.floor(Date.now() / 1000) + Number(tok.expires_in || 0) - 60,
  };
  save(d);
}

function remove(id) {
  const d = load();
  if (String(id) in d) {
    delete d[String(id)];
    save(d);
  }
}

module.exports = { all, count, get, saveMember, remove };
