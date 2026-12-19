const { ChannelType } = require('discord.js');
const {
  P, COLORS, botconfig, store, ok, fail, note, hasPerm, isBotOwner
} = require('../slash-core');
const container = require('../container');
const soutien = require('../soutien');
const honeypot = require('../honeypot');
const joinsettings = require('../joinsettings');
const ghostping = require('../ghostping');
const leave = require('../leave');
const automod = require('../automod');

const allowed = (i, perm = P.ManageGuild) => hasPerm(i.member, i.user, [perm]);
const panelAllowed = i => isBotOwner(i.user) || !!i.member?.permissions?.has(P.Administrator);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

const defs = {};

defs.config = {
  name: 'config',
  description: 'Afficher un résumé de la configuration du bot sur ce serveur',
  category: 'config',
  perms: P.ManageGuild,
  execute: i => {
    if (!allowed(i)) return deny(i);
    const gid = i.guildId;
    const logs = store.peek(gid, 'logs') || {};
    const modRoles = store.peek(gid, 'modroles')?.roles || [];
    const muteRole = store.peek(gid, 'muterole')?.roleId;
    const autoRoles = store.peek(gid, 'autorole')?.roles || [];
    const join = store.peek(gid, 'join');
    const sou = store.peek(gid, 'soutien');
    const hp = store.peek(gid, 'honeypot');
    const gp = store.peek(gid, 'ghostping')?.channels || [];
    const am = store.peek(gid, 'automod');
    const lv = store.peek(gid, 'leave');
    const onOff = v => v ? '✅' : '❌';
    return note(i, 'Configuration du serveur', [
      `**Préfixe :** \`${botconfig.get().prefix || '+'}\``,
      `**Salon des logs :** ${logs.channelId ? `<#${logs.channelId}>` : 'aucun'}`,
      `**Rôles modérateurs :** ${modRoles.length ? modRoles.map(id => `<@&${id}>`).join(', ') : 'aucun'}`,
      `**Rôle mute :** ${muteRole ? `<@&${muteRole}>` : 'aucun'}`,
      `**Autorole :** ${autoRoles.length ? autoRoles.map(id => `<@&${id}>`).join(', ') : 'aucun'}`,
      `**Bienvenue :** ${join?.enabled ? `✅ <#${join.channelId}>` : '❌'} · **Départ :** ${lv?.enabled ? `✅ <#${lv.channelId}>` : '❌'}`,
      `**Soutien :** statut ${onOff(sou?.statusEnabled)} · tag ${onOff(sou?.tagEnabled)}`,
      `**Honeypot :** ${onOff(hp?.enabled)} · **Ghostping :** ${gp.length} salon(s)`,
      `**Automod :** antilien ${onOff(am?.antilink)} · anti-invite ${onOff(am?.antiinvite)} · antispam ${onOff(am?.antispam)} · anticaps ${onOff(am?.anticaps)} · antimention ${onOff(am?.antimention)} · mots interdits ${(am?.badwords || []).length}`
    ].join('\n'));
  }
};

defs.logs = {
  name: 'logs',
  description: 'Définir le salon des logs de modération',
  category: 'config',
  perms: P.ManageGuild,
  options: b => b
    .addChannelOption(o => o.setName('salon').setDescription('Salon des logs').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addBooleanOption(o => o.setName('desactiver').setDescription('Désactiver les logs')),
  execute: i => {
    if (!allowed(i)) return deny(i);
    const salon = i.options.getChannel('salon');
    const off = i.options.getBoolean('desactiver');
    const current = store.peek(i.guildId, 'logs')?.channelId;
    if (off) {
      store.set(i.guildId, 'logs', { channelId: null });
      return ok(i, 'Logs désactivés', 'Le bot n\'enverra plus de logs de modération.');
    }
    if (salon) {
      store.set(i.guildId, 'logs', { channelId: salon.id });
      return ok(i, 'Salon des logs défini', `Les logs seront envoyés dans <#${salon.id}>.`);
    }
    return note(i, 'Salon des logs', current ? `Le salon actuel est <#${current}>.` : 'Aucun salon de logs défini.');
  }
};

defs.autorole = {
  name: 'autorole',
  description: 'Gérer les rôles donnés automatiquement aux nouveaux membres',
  category: 'config',
  perms: P.ManageRoles,
  options: b => b
    .addSubcommand(sc => sc.setName('ajouter').setDescription('Ajouter un rôle automatique')
      .addRoleOption(o => o.setName('role').setDescription('Rôle à donner').setRequired(true)))
    .addSubcommand(sc => sc.setName('retirer').setDescription('Retirer un rôle automatique')
      .addRoleOption(o => o.setName('role').setDescription('Rôle à retirer').setRequired(true)))
    .addSubcommand(sc => sc.setName('liste').setDescription('Lister les rôles automatiques'))
    .addSubcommand(sc => sc.setName('vider').setDescription('Supprimer tous les rôles automatiques')),
  execute: i => {
    if (!allowed(i, P.ManageRoles)) return deny(i);
    const sub = i.options.getSubcommand();
    const cfg = store.peek(i.guildId, 'autorole') || { roles: [] };
    const roles = Array.isArray(cfg.roles) ? cfg.roles.slice() : [];
    if (sub === 'liste') {
      return note(i, 'Autorole', roles.length ? roles.map(id => `- <@&${id}>`).join('\n') : '*Aucun rôle automatique configuré.*');
    }
    if (sub === 'vider') {
      store.set(i.guildId, 'autorole', { roles: [] });
      return ok(i, 'Autorole vidé', 'Les nouveaux membres ne recevront plus de rôle automatique.');
    }
    const role = i.options.getRole('role');
    if (!role || role.id === i.guild.id) return fail(i, 'Rôle invalide.');
    if (sub === 'ajouter') {
      if (role.managed) return fail(i, 'Ce rôle est géré par une intégration et ne peut pas être attribué.');
      if (!role.editable) return fail(i, 'Ce rôle est au-dessus de mon rôle le plus haut.');
      if (roles.includes(role.id)) return fail(i, 'Ce rôle est déjà dans la liste.');
      if (roles.length >= 10) return fail(i, 'Limite de 10 rôles automatiques atteinte.');
      roles.push(role.id);
      store.set(i.guildId, 'autorole', { roles });
      return ok(i, 'Rôle automatique ajouté', `<@&${role.id}> sera donné aux nouveaux membres.`);
    }
    if (!roles.includes(role.id)) return fail(i, 'Ce rôle n\'est pas dans la liste.');
    store.set(i.guildId, 'autorole', { roles: roles.filter(id => id !== role.id) });
    return ok(i, 'Rôle automatique retiré', `<@&${role.id}> ne sera plus donné aux nouveaux membres.`);
  }
};

defs.modrole = {
  name: 'modrole',
  description: 'Gérer les rôles autorisés à utiliser les commandes de modération',
  category: 'config',
  perms: P.ManageGuild,
  options: b => b
    .addSubcommand(sc => sc.setName('ajouter').setDescription('Ajouter un rôle modérateur')
      .addRoleOption(o => o.setName('role').setDescription('Rôle à autoriser').setRequired(true)))
    .addSubcommand(sc => sc.setName('retirer').setDescription('Retirer un rôle modérateur')
      .addRoleOption(o => o.setName('role').setDescription('Rôle à retirer').setRequired(true)))
    .addSubcommand(sc => sc.setName('liste').setDescription('Lister les rôles modérateurs'))
    .addSubcommand(sc => sc.setName('vider').setDescription('Supprimer tous les rôles modérateurs')),
  execute: i => {
    if (!allowed(i)) return deny(i);
    const sub = i.options.getSubcommand();
    const cfg = store.peek(i.guildId, 'modroles') || { roles: [] };
    const roles = Array.isArray(cfg.roles) ? cfg.roles.slice() : [];
    if (sub === 'liste') {
      return note(i, 'Rôles modérateurs', roles.length ? roles.map(id => `- <@&${id}>`).join('\n') : '*Aucun rôle modérateur configuré.*');
    }
    if (sub === 'vider') {
      store.set(i.guildId, 'modroles', { roles: [] });
      return ok(i, 'Rôles modérateurs vidés', 'Seuls les membres avec les permissions Discord pourront modérer.');
    }
    const role = i.options.getRole('role');
    if (!role || role.id === i.guild.id) return fail(i, 'Rôle invalide.');
    if (sub === 'ajouter') {
      if (roles.includes(role.id)) return fail(i, 'Ce rôle est déjà dans la liste.');
      if (roles.length >= 10) return fail(i, 'Limite de 10 rôles modérateurs atteinte.');
      roles.push(role.id);
      store.set(i.guildId, 'modroles', { roles });
      return ok(i, 'Rôle modérateur ajouté', `<@&${role.id}> peut maintenant utiliser les commandes de modération.`);
    }
    if (!roles.includes(role.id)) return fail(i, 'Ce rôle n\'est pas dans la liste.');
    store.set(i.guildId, 'modroles', { roles: roles.filter(id => id !== role.id) });
    return ok(i, 'Rôle modérateur retiré', `<@&${role.id}> ne peut plus utiliser les commandes de modération.`);
  }
};

defs.muterole = {
  name: 'muterole',
  description: 'Définir le rôle ajouté lors d\'un mute',
  category: 'config',
  perms: P.ManageRoles,
  options: b => b
    .addRoleOption(o => o.setName('role').setDescription('Rôle de mute'))
    .addBooleanOption(o => o.setName('retirer').setDescription('Retirer le rôle de mute configuré')),
  execute: i => {
    if (!allowed(i, P.ManageRoles)) return deny(i);
    const role = i.options.getRole('role');
    const remove = i.options.getBoolean('retirer');
    const current = store.peek(i.guildId, 'muterole')?.roleId;
    if (remove) {
      store.set(i.guildId, 'muterole', { roleId: null });
      return ok(i, 'Rôle de mute retiré', 'Les mutes utiliseront uniquement l\'exclusion temporaire Discord.');
    }
    if (!role) {
      return note(i, 'Rôle de mute', current ? `Le rôle actuel est <@&${current}>.` : 'Aucun rôle de mute configuré : les mutes utilisent l\'exclusion temporaire Discord.');
    }
    if (role.id === i.guild.id || role.managed) return fail(i, 'Rôle invalide.');
    if (!role.editable) return fail(i, 'Ce rôle est au-dessus de mon rôle le plus haut.');
    store.set(i.guildId, 'muterole', { roleId: role.id });
    return ok(i, 'Rôle de mute défini', `<@&${role.id}> sera ajouté lors des mutes et retiré lors des unmutes.`);
  }
};

defs.leave = {
  name: 'leave',
  description: 'Configurer le message de départ des membres',
  category: 'config',
  perms: P.ManageGuild,
  options: b => b
    .addChannelOption(o => o.setName('salon').setDescription('Salon du message de départ').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption(o => o.setName('message').setDescription('Message (variables de /variables)').setMaxLength(1000))
    .addBooleanOption(o => o.setName('activer').setDescription('Activer le message de départ'))
    .addBooleanOption(o => o.setName('desactiver').setDescription('Désactiver le message de départ')),
  execute: i => {
    if (!allowed(i)) return deny(i);
    const cur = { ...leave.DEFAULTS, ...(store.peek(i.guildId, 'leave') || {}) };
    const salon = i.options.getChannel('salon');
    const message = i.options.getString('message');
    const enable = i.options.getBoolean('activer');
    const disable = i.options.getBoolean('desactiver');
    const touched = !!salon || message !== null || enable !== null || disable !== null;
    if (!touched) {
      return note(i, 'Message de départ', [
        `**Statut :** ${cur.enabled ? '✅ activé' : '❌ désactivé'}`,
        `**Salon :** ${cur.channelId ? `<#${cur.channelId}>` : 'aucun'}`,
        `**Message :** ${cur.message}`
      ].join('\n'));
    }
    if (salon) cur.channelId = salon.id;
    if (message !== null) cur.message = message.trim() || leave.DEFAULTS.message;
    if (disable) cur.enabled = false;
    if (enable) {
      if (!cur.channelId) return fail(i, 'Choisis d\'abord un salon avec l\'option `salon`.');
      cur.enabled = true;
    }
    store.set(i.guildId, 'leave', cur);
    return ok(i, 'Message de départ enregistré', [
      `**Statut :** ${cur.enabled ? '✅ activé' : '❌ désactivé'}`,
      `**Salon :** ${cur.channelId ? `<#${cur.channelId}>` : 'aucun'}`,
      `**Message :** ${cur.message}`
    ].join('\n'));
  }
};

function toggleAutomod(key, label) {
  return {
    name: key,
    description: `Activer ou désactiver l'option ${label} de l'automod`,
    category: 'protection',
    perms: P.ManageGuild,
    options: b => b.addBooleanOption(o => o.setName('activer').setDescription('Activer (oui) ou désactiver (non) ; vide = voir l\'état')),
    execute: i => {
      if (!allowed(i)) return deny(i);
      const s = automod.settings(i.guildId);
      const value = i.options.getBoolean('activer');
      if (value === null) {
        return note(i, `Automod : ${label}`, `**Statut :** ${s[key] ? '✅ activé' : '❌ désactivé'}`);
      }
      s[key] = value;
      store.set(i.guildId, 'automod', s);
      return ok(i, `Automod : ${label}`, `**Statut :** ${value ? '✅ activé' : '❌ désactivé'}`);
    }
  };
}

defs.antilink = toggleAutomod('antilink', 'antilien');
defs.antiinvite = toggleAutomod('antiinvite', 'anti-invitation Discord');
defs.antispam = toggleAutomod('antispam', 'antispam');
defs.anticaps = toggleAutomod('anticaps', 'anticaps');
defs.antimention = toggleAutomod('antimention', 'antimention');

defs.anti = {
  name: 'anti',
  description: 'Afficher l\'état des protections du serveur (antilien, anti-invitation, antispam, anticaps, antimention, mots interdits)',
  category: 'protection',
  perms: P.ManageGuild,
  execute: i => {
    if (!allowed(i)) return deny(i);
    const s = automod.settings(i.guildId);
    const onOff = v => (v ? 'activé' : 'désactivé');
    return note(i, 'Protection du serveur', [
      `**antilink :** ${onOff(s.antilink)}`,
      `**antiinvite :** ${onOff(s.antiinvite)}`,
      `**antispam :** ${onOff(s.antispam)}`,
      `**anticaps :** ${onOff(s.anticaps)}`,
      `**antimention :** ${onOff(s.antimention)}`,
      `**badwords :** ${(s.badwords || []).length} mot(s) interdit(s)`,
      '',
      'Active ou désactive chaque protection avec sa commande, par exemple `+antilink oui`.'
    ].join('\n'));
  }
};

defs.badwords = {
  name: 'badwords',
  description: 'Gérer la liste des mots interdits par l\'automod',
  category: 'protection',
  perms: P.ManageGuild,
  options: b => b
    .addSubcommand(sc => sc.setName('ajouter').setDescription('Ajouter un mot interdit')
      .addStringOption(o => o.setName('mot').setDescription('Mot à interdire').setRequired(true).setMaxLength(50)))
    .addSubcommand(sc => sc.setName('retirer').setDescription('Retirer un mot interdit')
      .addStringOption(o => o.setName('mot').setDescription('Mot à retirer').setRequired(true).setMaxLength(50)))
    .addSubcommand(sc => sc.setName('liste').setDescription('Lister les mots interdits'))
    .addSubcommand(sc => sc.setName('vider').setDescription('Vider la liste des mots interdits')),
  execute: i => {
    if (!allowed(i)) return deny(i);
    const sub = i.options.getSubcommand();
    const s = automod.settings(i.guildId);
    const words = Array.isArray(s.badwords) ? s.badwords.slice() : [];
    if (sub === 'liste') {
      return note(i, 'Mots interdits', words.length ? words.map(w => `- \`${w}\``).join('\n') : '*Aucun mot interdit configuré.*');
    }
    if (sub === 'vider') {
      s.badwords = [];
      store.set(i.guildId, 'automod', s);
      return ok(i, 'Mots interdits', 'La liste des mots interdits a été vidée.');
    }
    const word = i.options.getString('mot').trim().toLowerCase();
    if (!word) return fail(i, 'Mot invalide.');
    if (sub === 'ajouter') {
      if (words.includes(word)) return fail(i, 'Ce mot est déjà dans la liste.');
      if (words.length >= 200) return fail(i, 'Limite de 200 mots interdits atteinte.');
      words.push(word);
      s.badwords = words;
      store.set(i.guildId, 'automod', s);
      return ok(i, 'Mot interdit ajouté', `\`${word}\` sera supprimé automatiquement par l'automod.`);
    }
    if (!words.includes(word)) return fail(i, 'Ce mot n\'est pas dans la liste.');
    s.badwords = words.filter(w => w !== word);
    store.set(i.guildId, 'automod', s);
    return ok(i, 'Mot interdit retiré', `\`${word}\` n'est plus filtré.`);
  }
};

defs.joinsettings = {
  name: 'joinsettings',
  description: 'Ouvrir le panneau de configuration des messages de bienvenue',
  category: 'config',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return joinsettings.openInteraction(i);
  }
};

defs.soutien = {
  name: 'soutien',
  description: 'Ouvrir le panneau de configuration des rôles soutien',
  category: 'config',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return soutien.openInteraction(i);
  }
};

defs.honeypot = {
  name: 'honeypot',
  description: 'Ouvrir le panneau de configuration du honeypot',
  category: 'config',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return honeypot.openInteraction(i);
  }
};

defs.container = {
  name: 'container',
  description: 'Ouvrir le constructeur de containers',
  category: 'config',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return container.openBuilderInteraction(i);
  }
};

defs.ghostping = {
  name: 'ghostping',
  description: 'Gérer les salons ghostping (mention temporaire des nouveaux membres)',
  category: 'config',
  perms: P.ManageGuild,
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('Action').setRequired(true)
      .addChoices(
        { name: 'Ajouter un salon', value: 'ajouter' },
        { name: 'Retirer un salon', value: 'retirer' },
        { name: 'Lister les salons', value: 'lister' },
        { name: 'Tout vider', value: 'vider' }
      ))
    .addChannelOption(o => o.setName('salon').setDescription('Salon concerné').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const action = i.options.getString('action');
    const list = ghostping.channels(i.guildId);
    if (action === 'lister') return i.reply(ghostping.renderList(i.guild));
    if (action === 'vider') {
      ghostping.setChannels(i.guildId, []);
      return ok(i, 'Ghostping vidé', 'Tous les salons ghostping ont été retirés.');
    }
    const salon = i.options.getChannel('salon');
    if (!salon) return fail(i, 'Choisis un salon avec l\'option `salon`.');
    if (action === 'ajouter') {
      if (list.includes(salon.id)) return fail(i, 'Ce salon est déjà dans la liste ghostping.');
      ghostping.setChannels(i.guildId, [...list, salon.id]);
      return ok(i, 'Salon ghostping ajouté', `<#${salon.id}> recevra une mention temporaire à chaque nouveau membre.`);
    }
    if (!list.includes(salon.id)) return fail(i, 'Ce salon n\'est pas dans la liste ghostping.');
    ghostping.setChannels(i.guildId, list.filter(id => id !== salon.id));
    return ok(i, 'Salon ghostping retiré', `<#${salon.id}> ne recevra plus de mention temporaire.`);
  }
};

defs.variables = {
  name: 'variables',
  description: 'Afficher les variables utilisables dans les messages de bienvenue et de départ',
  category: 'config',
  execute: i => i.reply(joinsettings.renderVariables())
};

defs.testwelcome = {
  name: 'testwelcome',
  description: 'Envoyer un aperçu du message de bienvenue configuré',
  category: 'config',
  perms: P.ManageGuild,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    const preview = joinsettings.preview(i.member);
    if (!preview) return fail(i, 'Aucun message de bienvenue n\'est configuré. Utilise `/joinsettings`.');
    try {
      await i.channel.send(preview);
      return ok(i, 'Aperçu envoyé', 'Le message de bienvenue a été envoyé dans ce salon.');
    } catch (e) {
      return fail(i, `Impossible d'envoyer l'aperçu : ${e.message}`);
    }
  }
};

module.exports = defs;
