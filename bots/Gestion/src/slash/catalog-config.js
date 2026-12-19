const { ChannelType } = require('discord.js');
const {
  P, COLORS, botconfig, store, ok, fail, note, hasPerm, isBotOwner, isBotBuyer
} = require('../slash-core');
const container = require('../container');
const soutien = require('../soutien');
const honeypot = require('../honeypot');
const joinsettings = require('../joinsettings');
const ghostping = require('../ghostping');
const leave = require('../leave');
const automod = require('../automod');

const allowed = (i, perm = P.ManageGuild) => hasPerm(i.member, i.user, [perm]);
const panelAllowed = i => isBotOwner(i.user) || isBotBuyer(i.user) || !!i.member?.permissions?.has(P.Administrator);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

const defs = {};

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
  category: 'utilitaires',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return joinsettings.openInteraction(i);
  }
};

defs.soutien = {
  name: 'soutien',
  description: 'Ouvrir le panneau de configuration des rôles soutien',
  category: 'utilitaires',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return soutien.openInteraction(i);
  }
};

defs.honeypot = {
  name: 'honeypot',
  description: 'Ouvrir le panneau de configuration du honeypot',
  category: 'utilitaires',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return honeypot.openInteraction(i);
  }
};

defs.container = {
  name: 'container',
  description: 'Ouvrir le constructeur de containers',
  category: 'utilitaires',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    return container.openBuilderInteraction(i);
  }
};

defs.ghostping = {
  name: 'ghostping',
  description: 'Gérer les salons ghostping (mention temporaire des nouveaux membres)',
  category: 'utilitaires',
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
  category: 'utilitaires',
  execute: i => i.reply(joinsettings.renderVariables())
};

module.exports = defs;
