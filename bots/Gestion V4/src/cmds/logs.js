const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const { payload, COLORS, resolveChannel } = require('../core');
const logs = require('../logs');
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

function setter(name, type, label) {
  return {
    name, description: `Définir le ${label}`, category: 'logs', usage: '<#salon>',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const arg = ctx.args[0];
      if (!arg) return ctx.fail(`Utilisation : \`${ctx.prefix}${name} <#salon>\``);
      const channel = resolveChannel(ctx.guild, arg, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!channel) return ctx.fail('Merci de mentionner un salon valide.');
      logs.setChannelId(ctx.guild.id, type, channel.id);
      await ctx.ok(label[0].toUpperCase() + label.slice(1), `**${label}** défini sur <#${channel.id}>.`);
      await channel.send(payload({
        title: `${label} mis à jour`,
        body: `Ce salon est désormais utilisé pour __toutes__ les **${label}** du serveur.\n**Exécuteur :** <@${ctx.author.id}>`,
        color: COLORS.gray,
        footer: '© Glow Bots'
      })).catch(() => {});
    }
  };
}

module.exports = [
  setter('modlog', 'modlog', 'logs modération'),
  setter('messagelog', 'messagelog', 'logs messages'),
  setter('raidlog', 'raidlog', 'logs raid'),
  setter('boostlog', 'boostlog', 'logs boost'),
  setter('ticketlog', 'ticketlog', 'logs tickets'),
  setter('embedlog', 'embedlog', 'logs embeds'),
  setter('setalerte', 'alerteperm', "salon d'alerte"),
  setter('setsuggest', 'suggestions', 'salon suggestions'),
  {
    name: 'presetlogs', description: 'Créer automatiquement la catégorie et tous les salons de logs', category: 'logs',
    execute: async ctx => {
      if (!ctx.can([P.Administrator])) return deny(ctx);
      const guild = ctx.guild;
      const me = guild.members.me;
      if (!me?.permissions.has(P.ManageChannels)) return ctx.fail("Il me manque la permission « Gérer les salons ».");
      await ctx.note('Logs', 'Création de la **catégorie des logs** en cours...');
      const hidden = [
        { id: guild.id, deny: [P.ViewChannel] },
        { id: me.id, allow: [P.ViewChannel, P.SendMessages] }
      ];
      const category = await guild.channels.create({ name: 'LOGS', type: ChannelType.GuildCategory, permissionOverwrites: hidden });
      const channels = [
        ['alerte-perm', 'alerteperm'],
        ['logs-message', 'messagelog'],
        ['logs-raid', 'raidlog'],
        ['logs-mod', 'modlog'],
        ['logs-ticket', 'ticketlog'],
        ['logs-boost', 'boostlog'],
        ['logs-embed', 'embedlog']
      ];
      let created = 0;
      for (const [name, type] of channels) {
        const ch = await guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: hidden });
        logs.setChannelId(guild.id, type, ch.id);
        created++;
      }
      return ctx.ok('Logs', `Catégorie **LOGS** créée avec succès : ${created} salons configurés.`);
    }
  }
];
