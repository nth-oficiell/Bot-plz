const { SlashCommandBuilder, ChannelType, InteractionContextType, MessageFlags } = require('discord.js');
const E = require('../src/event');

module.exports = {
  data: new SlashCommandBuilder().setName('roue').setDescription('Envoyer le panneau de la roue')
    .setContexts(InteractionContextType.Guild)
    .addChannelOption(o => o.setName('salon').setDescription('Salon du panneau').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  async execute(i, client, sub) {
    if (!E.isOwner(i.user.id, sub)) return i.reply(E.secret([`## ${E.EMO.erreur} Refusé`, 'Réservé au propriétaire du bot.']));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const id = i.options.getChannel('salon').id;
    try {
      const channel = await client.channels.fetch(id);
      await channel.send(E.wheelView(i.guildId));
    } catch (e) {
      console.error('[event] roue', e.message);
      return i.editReply(E.box([`## ${E.EMO.erreur} Envoi impossible`, 'Vérifie mes permissions dans ce salon.']));
    }
    await i.editReply(E.box([`## ${E.EMO.succes} Envoyé`, `Panneau envoyé dans <#${id}>.`]));
  }
};
