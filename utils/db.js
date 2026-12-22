const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const file = path.join(__dirname, '..', 'data', 'db.json');
fs.mkdirSync(path.dirname(file), { recursive: true });

const prevnames = require('./prevnames');

let data = {
  counter: 1000,
  subs: [],
  orders: [],
  settings: {},
  tickets: {},
  ticketCounter: 0,
  maintenance: { enabled: false, message: '' },
  coupons: {},
  blacklist: {}
};
const hadFile = fs.existsSync(file);
if (hadFile) data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };

// Ecritures regroupees : plusieurs save() rapproches ne font qu'une seule ecriture disque.
let dirty = false;
let timer = null;
// Dernier contenu ecrit : un save() sans changement reel n'ecrit rien sur le disque.
let lastWritten = hadFile ? JSON.stringify(data) : null;

function writeNow() {
  if (!dirty) return;
  dirty = false;
  if (timer) { clearTimeout(timer); timer = null; }
  const json = JSON.stringify(data);
  if (json === lastWritten) return;
  try {
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, file);
    lastWritten = json;
  } catch (e) {
    console.error('[db] sauvegarde impossible :', e.message);
  }
}

function save() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(writeNow, 300);
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  writeNow();
}

process.on('exit', flush);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { flush(); process.exit(0); });
}

const genCode = () => crypto.randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g).join('-');

function track(user) {
  prevnames.track(user);
}

// Migration : l'historique des pseudos vit maintenant dans data/prevnames.json.
if (data.prevnames !== undefined) {
  try {
    if (data.prevnames && typeof data.prevnames === 'object') prevnames.importLegacy(data.prevnames);
  } catch (e) {
    console.error('[db] migration des pseudos impossible :', e.message);
  }
  delete data.prevnames;
  save();
}

module.exports = { data, save, flush, genCode, track };
