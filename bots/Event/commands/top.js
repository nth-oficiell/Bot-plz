const { SlashCommandBuilder, ChannelType, InteractionContextType, MessageFlags } = require('discord.js');
const E = require('../src/event');

module.exports = {
  data: new SlashCommandBuilder().setName('top').setDescription('Envoyer le classement des points')
    .setContexts(InteractionContextType.Guild)
    .addChannelOption(o => o.setName('salon').setDescription('Salon du classement').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  async execute(i, client, sub) {
    if (!E.isOwner(i.user.id, sub)) return i.reply(E.secret([`## ${E.EMO.erreur} Refusé`, 'Réservé au propriétaire du bot.']));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const id = i.options.getChannel('salon').id;
    let message;
    try {
      const channel = await client.channels.fetch(id);
      message = await channel.send(E.topView(i.guildId));
    } catch (e) {
      console.error('[event] top', e.message);
      return i.editReply(E.box([`## ${E.EMO.erreur} Envoi impossible`, 'Vérifie que je peux voir ce salon et y écrire.', `-# Erreur Discord ${e.code ?? '?'} : ${String(e.message).slice(0, 500)}`]));
    }
    E.guild(i.guildId).top = { channelId: id, messageId: message.id, nextAt: Date.now() + 55000 };
    E.save();
    await i.editReply(E.box([`## ${E.EMO.succes} Envoyé`, `Classement envoyé dans <#${id}>, mis à jour toutes les minutes.`]));
  }
};
