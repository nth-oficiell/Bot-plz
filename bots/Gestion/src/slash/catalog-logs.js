const { ChannelType, PermissionFlagsBits } = require('discord.js');
const { P, fail, respond, hasPerm, td } = require('../slash-core');
const logs = require('../logs');
const { ContainerBuilder, sep, V2 } = require('../ui');

const allowed = i => hasPerm(i.member, i.user, [P.ManageGuild]);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

const defs = {};

function setter(name, type, label) {
  defs[name] = {
    name,
    description: `Définir le ${label}`,
    category: 'logs',
    perms: P.ManageGuild,
    options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon à utiliser').setRequired(true)
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
    execute: async i => {
      if (!allowed(i)) return deny(i);
      const channel = i.options.getChannel('salon');
      if (!channel) return fail(i, 'Merci de mentionner un salon valide.');
      logs.setChannelId(i.guildId, type, channel.id);
      await respond(i, { body: `**${label}** défini sur ${channel}`, ephemeral: false });
      const c = new ContainerBuilder()
        .addTextDisplayComponents(td(`## ${label} mis à jour`))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(td(`Ce salon est désormais utilisé pour __toutes__ les **${label}** du serveur.\n**Exécuteur :** <@${i.user.id}>`));
      await channel.send({ components: [c], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
    }
  };
}

setter('modlog', 'modlog', 'logs modération');
setter('messagelog', 'messagelog', 'logs messages');
setter('raidlog', 'raidlog', 'logs raid');
setter('boostlog', 'boostlog', 'logs boost');
setter('ticketlog', 'ticketlog', 'logs tickets');
setter('embedlog', 'embedlog', 'logs embeds');
setter('setalerte', 'alerteperm', "salon d'alerte");
setter('setsuggest', 'suggestions', 'salon suggestions');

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
    const category = await guild.channels.create({ name: 'LOGS', type: ChannelType.GuildCategory, permissionOverwrites: hidden });
    const channels = [
      ['alerte-perm', 'alerteperm'],
      ['logs-message', 'messagelog'],
      ['logs-raid', 'raidlog'],
      ['logs-mod', 'modlog'],
      ['logs-boost', 'boostlog'],
      ['logs-ticket', 'ticketlog'],
      ['logs-embed', 'embedlog'],
    ];
    for (const [name, type] of channels) {
      const ch = await guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: hidden });
      logs.setChannelId(guild.id, type, ch.id);
    }
    return respond(i, { body: `Catégorie **LOGS** créée avec succès : ${channels.length} salons configurés.`, ephemeral: false });
  }
};

module.exports = defs;
