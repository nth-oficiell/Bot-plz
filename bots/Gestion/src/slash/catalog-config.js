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
const globalcfg = require('../globalcfg');
const perms = require('../permissions');

const allowed = (i, perm = P.ManageGuild) => hasPerm(i.member, i.user, [perm]);
const panelAllowed = i => isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || !!i.member?.permissions?.has(P.Administrator);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

const defs = {};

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

defs.sethelpall = {
  name: 'sethelpall',
  description: 'Choisir le type de +helpall (menu déroulant ou liste groupée)',
  category: 'permission',
  perms: P.Administrator,
  options: b => b
    .addStringOption(o => o.setName('type').setDescription('Type d\'affichage de +helpall').setRequired(true)
      .addChoices(
        { name: 'Menu (sélecteur par permission)', value: 'menu' },
        { name: 'Liste (toutes les permissions sur une page)', value: 'liste' },
      )),
  execute: i => {
    const canManage = isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || i.user.id === i.guild.ownerId
      || !!i.member?.permissions?.has(P.Administrator) || perms.memberLevel(i.guild, i.member, i.user.id) >= perms.MAX_LEVEL;
    if (!canManage) return deny(i);
    const type = i.options.getString('type') === 'liste' ? 'liste' : 'menu';
    globalcfg.set({ helpAllType: type });
    return ok(i, 'Type de +helpall modifié', `Le prochain \`+helpall\` utilisera le type **${type === 'liste' ? 'liste groupée' : 'menu déroulant'}**.`);
  }
};

module.exports = defs;
