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


// +perm affiche la liste des commandes par permission (même rendu que +helpall type liste),
// seulement pour les permissions qui ont des commandes, sans le groupe Public.
{
  const permissions = require('../permissions');
  const globalcfg = require('../globalcfg');
  const owner = require('../owner');
  defs.perm.execute = i => {
    const gc = globalcfg.get();
    const prev = gc.helpAllType;
    gc.helpAllType = 'liste';
    let out;
    try {
      out = permissions.renderHelpAll(i.guild, i.user?.id || '0', '0', 0, owner.guildPrefix(i?.guildId || i?.guild?.id), true);
    } finally {
      gc.helpAllType = prev;
    }
    return i.reply(out);
  };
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
