const { SlashCommandBuilder, ChannelType, InteractionContextType, MessageFlags } = require('discord.js');
const E = require('../src/event');

module.exports = {
  data: new SlashCommandBuilder().setName('startquiz').setDescription('Activer ou arrêter le quiz automatique')
    .setContexts(InteractionContextType.Guild)
    .addBooleanOption(o => o.setName('actif').setDescription('True pour lancer, False pour arrêter').setRequired(true))
    .addChannelOption(o => o.setName('salon').setDescription('Salon du quiz').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  async execute(i, client, sub) {
    if (!E.isOwner(i.user.id, sub)) return i.reply(E.secret([`## ${E.EMO.erreur} Refusé`, 'Réservé au propriétaire du bot.']));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const g = E.guild(i.guildId);
    const quiz = (g.quiz ??= {});
    if (!i.options.getBoolean('actif')) {
      quiz.enabled = false;
      quiz.current = null;
      E.save();
      return i.editReply(E.box([`## ${E.EMO.succes} Arrêté`, 'Le quiz automatique est désactivé.']));
    }
    const previous = quiz.channelId;
    quiz.channelId = i.options.getChannel('salon')?.id || i.channelId;
    try {
      await E.sendQuiz(client, i.guildId);
    } catch (e) {
      console.error('[event] quiz', e.message);
      quiz.channelId = previous;
      return i.editReply(E.box([`## ${E.EMO.erreur} Envoi impossible`, 'Vérifie que je peux voir ce salon et y écrire.']));
    }
    quiz.enabled = true;
    quiz.nextAt = Date.now() + E.conf(i.guildId).quizHours * E.HOUR;
    E.save();
    await i.editReply(E.box([`## ${E.EMO.succes} Quiz lancé`, `Une question toutes les **${E.conf(i.guildId).quizHours} h** dans <#${quiz.channelId}>. La première vient d’être envoyée.`]));
  }
};
