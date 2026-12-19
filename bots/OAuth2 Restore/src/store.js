const fs = require('fs');
const path = require('path');
const { dataDir } = require('./botconfig');

const FILE = path.join(dataDir(), 'members.json');

function load() {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

function save(d) {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[oauth2-restore]', e.message);
  }
}

const all = () => Object.values(load());
const count = () => all().length;
const get = id => load()[String(id)] || null;

function saveMember(id, username, tok) {
  const d = load();
  d[String(id)] = {
    user_id: String(id),
    username,
    access_token: tok.access_token,
    refresh_token: tok.refresh_token,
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
