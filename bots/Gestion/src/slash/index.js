const { build } = require('../slash-core');

const LABELS = {
  info: 'Informations',
  utilitaires: 'Utilitaires',
  protection: 'Protection du serveur',
  moderation: 'Modération',
  logs: 'Logs',
  permission: 'Permission',
  vocal: 'Gestion des vocals',
  fun: 'Fun',
  invites: 'Traqueur d’invitations'
};

const CATALOGS = [
  require('./catalog-info'),
  require('./catalog-config'),
  require('./catalog-giveaway'),
  require('./catalog-fun'),
  require('./catalog-moderation'),
  require('./catalog-warnlist'),
  require('./catalog-antiraid'),
  require('./catalog-logs'),
  require('./catalog-permission'),
  require('./catalog-vocal'),
  require('./catalog-invites'),
  require('./catalog-communaute')
];

const defs = Object.assign({}, ...CATALOGS);

for (const [key, def] of Object.entries(defs)) {
  if (!def.name) def.name = key;
  if (def.name !== key) throw new Error(`Commande ${key} : nom incohérent (${def.name}).`);
}


// +perm affiche les rôles de chaque permission (Permission 1 à Perm Admin).
{
  const permissions = require('../permissions');
  const owner = require('../owner');
  defs.perm.execute = i => i.reply(permissions.renderPerm(i.guild, owner.guildPrefix(i?.guildId || i?.guild?.id)));
}

const built = new Map();
function all(includePrefixOnly = false) {
  return Object.values(defs).filter(def => includePrefixOnly || !def.prefixOnly).map(def => ({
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
