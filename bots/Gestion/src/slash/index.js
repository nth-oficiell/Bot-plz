const { build } = require('../slash-core');

const LABELS = {
  info: 'Informations',
  config: 'Configuration',
  mod: 'Modération',
  messages: 'Messages',
  utility: 'Utilitaires',
  fun: 'Fun'
};

const CATALOGS = [
  require('./catalog-info'),
  require('./catalog-config'),
  require('./catalog-mod'),
  require('./catalog-messages'),
  require('./catalog-utility'),
  require('./catalog-fun')
];

const defs = Object.assign({}, ...CATALOGS);

for (const [key, def] of Object.entries(defs)) {
  if (!def.name) def.name = key;
  if (def.name !== key) throw new Error(`Commande ${key} : nom incohérent (${def.name}).`);
}

const built = new Map();
function all() {
  return Object.values(defs).map(def => ({
    name: def.name,
    description: def.description,
    category: def.category
  }));
}
function make(name) {
  if (!built.has(name)) {
    const def = defs[name];
    if (!def) throw new Error(`Commande inconnue : ${name}`);
    built.set(name, build(def));
  }
  return built.get(name);
}
function names() {
  return Object.keys(defs);
}

module.exports = { LABELS, all, make, names, defs };
