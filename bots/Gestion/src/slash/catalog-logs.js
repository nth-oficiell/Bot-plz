const { ChannelType, PermissionFlagsBits } = require('discord.js');
const { P, fail, respond, hasPerm, td } = require('../slash-core');
const logs = require('../logs');
const { ContainerBuilder, V2 } = require('../ui');

const allowed = i => hasPerm(i.member, i.user, [P.ManageGuild]);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

const defs = {};

function setter(name, type, label) {
  defs[name] = {
    name,
    description: `Choisir le salon pour ${label}`,
    category: 'logs',
    perms: P.ManageGuild,
    options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon à utiliser').setRequired(true)
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
    execute: async i => {
      if (!allowed(i)) return deny(i);
      const channel = i.options.getChannel('salon');
      if (!channel) return fail(i, 'Merci de mentionner un salon valide.');
      logs.setChannelId(i.guildId, type, channel.id);
      await respond(i, { body: `${label[0].toUpperCase()}${label.slice(1)} iront dans ${channel}.`, ephemeral: false });
      const c = new ContainerBuilder()
        .addTextDisplayComponents(td(`Ce salon reçoit maintenant **${label}**.\n-# Choisi par <@${i.user.id}>`));
      await channel.send({ components: [c], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
    }
  };
}

setter('modlog', 'modlog', 'les logs de modération');
setter('messagelog', 'messagelog', 'les logs des messages');
setter('raidlog', 'raidlog', 'les logs des raids');
setter('boostlog', 'boostlog', 'les logs des boosts');
setter('embedlog', 'embedlog', 'les logs des embeds');
setter('setalerte', 'alerteperm', 'les alertes');
setter('setsuggest', 'suggestions', 'les suggestions');
setter('joinlog', 'joinlog', 'les logs des arrivées et départs');
setter('voicelog', 'voicelog', 'les logs des vocaux');
setter('rolelog', 'rolelog', 'les logs des rôles');
setter('channellog', 'channellog', 'les logs des salons');
setter('memberlog', 'memberlog', 'les logs des membres');
setter('invitelog', 'invitelog', 'les logs des invitations');
setter('serverlog', 'serverlog', 'les logs du serveur');

defs.presetlogs = {
  name: 'presetlogs',
  description: 'Créer automatiquement la catégorie et tous les salons de logs',
  category: 'logs',
  perms: P.Administrator,
  execute: async i => {
    if (!hasPerm(i.member, i.user, [P.Administrator])) return deny(i);
    const guild = i.guild;
    await respond(i, { body: 'Création de la **catégorie des logs** en cours...', ephemeral: false });
    const hidden = [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
    ];
    const category = await guild.channels.create({ name: '@glowbots [presetlogs]', type: ChannelType.GuildCategory, permissionOverwrites: hidden });
    const channels = [
      ['alerte-perm', 'alerteperm'],
      ['logs-message', 'messagelog'],
      ['logs-raid', 'raidlog'],
      ['logs-mod', 'modlog'],
      ['logs-boost', 'boostlog'],
      ['logs-ticket', 'ticketlog'],
      ['logs-embed', 'embedlog'],
      ['logs-arrivees', 'joinlog'],
      ['logs-vocal', 'voicelog'],
      ['logs-roles', 'rolelog'],
      ['logs-salons', 'channellog'],
      ['logs-membres', 'memberlog'],
      ['logs-invitations', 'invitelog'],
      ['logs-serveur', 'serverlog'],
    ];
    for (const [name, type] of channels) {
      const ch = await guild.channels.create({ name: `🗂️・${name}`, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: hidden });
      logs.setChannelId(guild.id, type, ch.id);
    }
    return respond(i, { body: `Catégorie **@glowbots [presetlogs]** créée avec succès : ${channels.length} salons configurés.`, ephemeral: false });
  }
};

module.exports = defs;
