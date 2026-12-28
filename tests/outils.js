// Outils des essais. Rien ne touche au dossier du projet ni à Discord : chaque essai travaille sur une copie temporaire.
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'glow-'));
fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(TMP, 'node_modules'), 'dir');
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });

// Produits qu'on ne maintient pas ici.
const HORS = new Set(['Raid', 'Dmall', 'Everyone', 'Boost']);
const bots = () => fs.readdirSync(path.join(ROOT, 'bots')).filter(b => !HORS.has(b) && fs.existsSync(path.join(ROOT, 'bots', b, 'product.json')));

let n = 0;
// Copie neuve d'un bot, avec une configuration vide. Renvoie son chemin.
// `manager` : le bot est rangé dans ce manager, comme en vrai (Event s'en sert).
function copieBot(nom, config = {}, manager = null) {
  const dir = manager ? path.join(manager, 'Buyer', String(++n)) : path.join(TMP, `bot${++n}`);
  fs.cpSync(path.join(ROOT, 'bots', nom), dir, { recursive: true, filter: f => path.basename(f) !== 'data' });
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  const product = JSON.parse(fs.readFileSync(path.join(dir, 'product.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'config.js'), `module.exports = ${JSON.stringify({ ...product.defaults, token: 'faux', ownerId: '1', ...config })};`);
  return dir;
}
// Copie neuve du manager (sans les bots), avec une base vide.
function copieManager(config = {}) {
  const dir = path.join(TMP, `manager${++n}`);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  for (const d of ['utils', 'handlers', 'commands', 'events', 'web', 'index.js', 'config.js', 'package.json']) fs.cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true });
  const file = path.join(dir, 'config.js');
  fs.writeFileSync(file, `module.exports = ${JSON.stringify({ ...require(file), token: 'faux', ownerIds: ['1'], channels: {}, ...config })};`);
  delete require.cache[require.resolve(file)];
  return dir;
}

const fichiers = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  if (['node_modules', 'data', 'Buyer', 'assets', '.git', 'appli'].includes(e.name)) return [];
  const f = path.join(dir, e.name);
  return e.isDirectory() ? fichiers(f) : f.endsWith('.js') ? [f] : [];
});

// Tout le texte d'un message en container, boutons compris.
function texte(p) {
  const lire = c => (c.type === 10 ? c.content : c.type === 2 ? `[${c.label}]` : [...(c.components || []), c.accessory].filter(Boolean).map(lire).join('\n'));
  return (p?.components || []).map(c => lire(c.toJSON ? c.toJSON() : c)).join('\n');
}

module.exports = { ROOT, TMP, HORS, bots, copieBot, copieManager, fichiers, texte };
