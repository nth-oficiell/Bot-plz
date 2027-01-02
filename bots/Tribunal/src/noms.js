// Le nom de chaque commande se change. Une commande garde son nom interne (`key`, celui du code) ; le nom affiché est dans data/noms.json.
// Un nom vaut pour tout le bot : Discord publie les commandes / une seule fois pour tous ses serveurs.
const store = require('./store').open('noms.json');

const RESERVED = new Set(['owner', 'mybot', 'help', 'prefix']);
const OK = /^[\p{Ll}\p{Lm}\p{Lo}\p{N}_-]{1,32}$/u;
const flat = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const names = () => store.get('noms');
// Le catalogue est donné au démarrage par run.js : { clé: { alias: [] } }.
let C = {};
const init = catalogue => { C = catalogue; };

const nameOf = key => names()[key] || key;
// Le mot tapé avec le préfixe : le nom choisi d'abord, puis le nom d'origine et ses raccourcis.
function keyOf(word) {
  const w = flat(word);
  return Object.keys(C).find(k => flat(nameOf(k)) === w) || Object.keys(C).find(k => flat(k) === w || C[k].alias?.some(a => flat(a) === w)) || null;
}
// Renvoie une phrase si le nom ne va pas, sinon null. Vide : le nom d'origine revient.
function set(key, wanted) {
  if (!Object.hasOwn(C, key)) return 'Cette commande n’existe pas.';
  const name = String(wanted || '').trim().toLowerCase().replace(/^\//, '').replace(/\s+/g, '-');
  if (!name || name === key) { delete names()[key]; store.save(); return null; }
  if (!OK.test(name)) return 'Le nom doit faire 32 caractères au plus : lettres, chiffres, tiret ou tiret bas, sans espace.';
  if (RESERVED.has(name) && name !== key) return `Le nom \`${name}\` est déjà pris par une commande du bot.`;
  const other = Object.keys(C).find(k => k !== key && flat(nameOf(k)) === flat(name));
  if (other) return `Le nom \`${name}\` est déjà celui d’une autre commande.`;
  names()[key] = name; store.save();
  return null;
}
// Met les nouveaux noms en ligne, sans redémarrer le bot.
function apply(client) {
  const list = [...client.commands.values()];
  client.commands.clear();
  for (const c of list) { if (c.key) c.data.setName(nameOf(c.key)); client.commands.set(c.data.name, c); }
  return client.refreshCommands?.();
}

module.exports = { init, nameOf, keyOf, set, apply, flat };
