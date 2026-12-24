const { SlashCommandBuilder, ChannelType, InteractionContextType, MessageFlags } = require('discord.js');
const E = require('../src/event');

module.exports = {
  data: new SlashCommandBuilder().setName('seth').setDescription('Régler l’envoi automatique des points')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption(o => o.setName('heures').setDescription('Toutes les combien d’heures').setRequired(true).setMinValue(1).setMaxValue(168))
    .addChannelOption(o => o.setName('salon').setDescription('Salon des envois').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  async execute(i, client, sub) {
    if (!E.isOwner(i.user.id, sub)) return i.reply(E.secret([`## ${E.EMO.erreur} Refusé`, 'Réservé au propriétaire du bot.']));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const g = E.guild(i.guildId);
    const hours = i.options.getInteger('heures');
    const previous = g.channelId;
    g.channelId = i.options.getChannel('salon')?.id || i.channelId;
    try {
      await E.sendDrop(client, i.guildId);
    } catch {
      g.channelId = previous;
      return i.editReply(E.box([`## ${E.EMO.erreur} Envoi impossible`, 'Vérifie que je peux voir ce salon et y écrire.']));
    }
    g.hours = hours;
    g.nextAt = Date.now() + hours * E.HOUR;
    E.save();
    await i.editReply(E.box([`## ${E.EMO.succes} Réglé`, `Un point toutes les **${hours} h** dans <#${g.channelId}>. Le premier vient d’être envoyé.`]));
  }
};
