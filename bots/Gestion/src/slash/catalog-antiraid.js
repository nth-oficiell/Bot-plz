const {
  P, store, ok, fail, respond, hasPerm, isBotOwner, isBotBuyer, botconfig
} = require('../slash-core');
const antiraid = require('../antiraid');

const panelAllowed = i => isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || !!i.member?.permissions?.has(P.Administrator);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const prefix = (i) => require('../owner').guildPrefix(i?.guildId || i?.guild?.id);
const ONOFF = [{ name: 'Activer', value: 'on' }, { name: 'Désactiver', value: 'off' }];
const word = v => (v ? 'activé' : 'désactivé');

const defs = {};

function simpleToggle(name, label, keys) {
  defs[name] = {
    name,
    description: `Activer ou désactiver ${label}`,
    category: 'protection',
    perms: P.Administrator,
    options: b => b.addStringOption(o => o.setName('etat').setDescription('on ou off').setRequired(true).addChoices(...ONOFF)),
    execute: i => {
      if (!panelAllowed(i)) return deny(i);
      const value = i.options.getString('etat') === 'on';
      antiraid.setFlags(i.guildId, keys, value);
      return respond(i, { body: `**${label[0].toUpperCase()}${label.slice(1)}** est maintenant **${word(value)}**`, ephemeral: false });
    }
  };
}

simpleToggle('antiadmin', "l'anti admin", ['antiadmin']);
simpleToggle('antiban', "l'anti ban", ['antiban']);
simpleToggle('antibot', "l'anti bot", ['antibot']);
simpleToggle('antidown', "l'anti down", ['antidown']);
simpleToggle('antieveryone', "l'anti everyone", ['antieveryone']);
simpleToggle('antiupdate', "l'anti update du serveur", ['antiupdate']);
simpleToggle('antiwebhook', "l'anti webhook", ['antiwebhook']);

function groupToggle(name, label, prefixKey) {
  const keys = { create: `${prefixKey}create`, delete: `${prefixKey}delete`, update: `${prefixKey}update` };
  const state = sc => sc.addStringOption(o => o.setName('etat').setDescription('on ou off').setRequired(true).addChoices(...ONOFF));
  defs[name] = {
    name,
    description: `Configurer l'${label} (on, off, create, delete, update)`,
    category: 'protection',
    perms: P.Administrator,
    options: b => b
      .addSubcommand(sc => sc.setName('on').setDescription(`Activer tout l'${label}`))
      .addSubcommand(sc => sc.setName('off').setDescription(`Désactiver tout l'${label}`))
      .addSubcommand(sc => state(sc.setName('create').setDescription(`${label} : création`)))
      .addSubcommand(sc => state(sc.setName('delete').setDescription(`${label} : suppression`)))
      .addSubcommand(sc => state(sc.setName('update').setDescription(`${label} : modification`))),
    execute: (i, client, sub) => {
      if (!panelAllowed(i)) return deny(i);
      const s = sub || i.options.getSubcommand();
      if (s === 'on' || s === 'off') {
        antiraid.setFlags(i.guildId, Object.values(keys), s === 'on');
        return respond(i, { body: `**L'${label}** est maintenant **${word(s === 'on')}**`, ephemeral: false });
      }
      const value = i.options.getString('etat') === 'on';
      antiraid.setFlag(i.guildId, keys[s], value);
      return respond(i, { body: `**L'${label} ${s}** est maintenant **${word(value)}**`, ephemeral: false });
    }
  };
}

groupToggle('antichannel', 'antichannel', 'antichannel');
groupToggle('antirole', 'antirole', 'antirole');

defs.antilink = {
  name: 'antilink',
  description: "Configurer l'antilink (all, invite, off)",
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('mode').setDescription('Mode de détection').setRequired(true).addChoices(
    { name: 'Tous les liens', value: 'all' },
    { name: 'Invitations de serveurs', value: 'invite' },
    { name: 'Désactivé', value: 'off' }
  )),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const mode = i.options.getString('mode');
    antiraid.setAntilink(i.guildId, mode);
    const text = {
      all: "**L'Antilink** détecte maintenant **tous les liens**",
      invite: "**L'Antilink** détecte maintenant **les invitations de serveurs**",
      off: "**L'Antilink** est maintenant **désactivé**"
    }[mode];
    return respond(i, { body: text, ephemeral: false });
  }
};

defs.secur = {
  name: 'secur',
  description: 'Afficher le panel des sécurités ou tout activer / désactiver',
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('etat').setDescription('on ou off (vide = afficher le panel)').addChoices(...ONOFF)),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const etat = i.options.getString('etat');
    if (etat) antiraid.setAll(i.guildId, etat === 'on');
    return i.reply(antiraid.renderSecur(i.guild, i.user.id, prefix(i)));
  }
};

defs.punition = {
  name: 'punition',
  description: "Configurer la punition de l'antiraid (derank, kick, ban)",
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('type').setDescription('Punition (vide = afficher le panel)').addChoices(
    { name: 'Derank', value: 'derank' }, { name: 'Kick', value: 'kick' }, { name: 'Ban', value: 'ban' }
  )),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const type = i.options.getString('type');
    if (type) {
      const s = antiraid.settings(i.guildId);
      s.punition = type;
      store.save();
    }
    return i.reply(antiraid.renderPunition(i.guild, i.user.id));
  }
};

defs.server = {
  name: 'server',
  description: 'Verrouiller ou déverrouiller le serveur (les nouveaux membres sont expulsés)',
  category: 'protection',
  perms: P.Administrator,
  options: b => b
    .addSubcommand(sc => sc.setName('lock').setDescription('Verrouiller le serveur'))
    .addSubcommand(sc => sc.setName('unlock').setDescription('Déverrouiller le serveur')),
  execute: (i, client, sub) => {
    if (!panelAllowed(i)) return deny(i);
    const s = antiraid.settings(i.guildId);
    const lock = (sub || i.options.getSubcommand()) === 'lock';
    if (lock && s.locked) return respond(i, { body: '**Le serveur est déjà verrouillé**', ephemeral: false });
    if (!lock && !s.locked) return respond(i, { body: "**Le serveur n'est pas verrouillé**", ephemeral: false });
    s.locked = lock;
    store.save();
    return respond(i, { body: `Le serveur est maintenant **${lock ? 'verrouillé' : 'déverrouillé'}**`, ephemeral: false });
  }
};

defs.bypass = {
  name: 'bypass',
  description: "Gérer la whitelist de l'antiraid (membres ignorés par les protections)",
  category: 'protection',
  perms: P.Administrator,
  options: b => b
    .addSubcommand(sc => sc.setName('add').setDescription('Ajouter un membre à la whitelist')
      .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true)))
    .addSubcommand(sc => sc.setName('remove').setDescription('Retirer un membre de la whitelist')
      .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true)))
    .addSubcommand(sc => sc.setName('list').setDescription('Afficher la whitelist')),
  execute: (i, client, sub) => {
    if (!panelAllowed(i)) return deny(i);
    const s = antiraid.settings(i.guildId);
    const list = Array.isArray(s.whitelist) ? s.whitelist.slice() : [];
    const action = sub || i.options.getSubcommand();
    if (action === 'list') {
      return respond(i, { title: 'Whitelist antiraid', body: list.length ? list.map(id => `- <@${id}> (\`${id}\`)`).join('\n') : '*Aucun membre dans la whitelist.*\nLe propriétaire du serveur et du bot sont toujours ignorés.', ephemeral: false });
    }
    const user = i.options.getUser('membre');
    if (!user) return fail(i, 'Membre introuvable.');
    if (action === 'add') {
      if (list.includes(user.id)) return fail(i, 'Ce membre est déjà dans la whitelist.');
      list.push(user.id);
    } else {
      if (!list.includes(user.id)) return fail(i, "Ce membre n'est pas dans la whitelist.");
      list.splice(list.indexOf(user.id), 1);
    }
    s.whitelist = list;
    store.save();
    return respond(i, { body: `${user} a été ${action === 'add' ? 'ajouté à' : 'retiré de'} la whitelist`, ephemeral: false });
  }
};

module.exports = defs;
