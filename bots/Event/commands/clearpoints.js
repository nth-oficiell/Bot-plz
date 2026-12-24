const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const E = require('../src/event');

module.exports = {
  data: new SlashCommandBuilder().setName('clearpoints').setDescription('Remettre les points d’un membre à zéro')
    .setContexts(InteractionContextType.Guild)
    .addUserOption(o => o.setName('user').setDescription('Le membre').setRequired(true)),
  async execute(i, client, sub) {
    if (!E.isOwner(i.user.id, sub)) return i.reply(E.secret([`## ${E.EMO.erreur} Refusé`, 'Réservé au propriétaire du bot.']));
    const user = i.options.getUser('user');
    const g = E.guild(i.guildId);
    const before = g.points[user.id] || 0;
    delete g.points[user.id];
    E.save();
    await i.reply(E.secret([`## ${E.EMO.succes} Points effacés`, `<@${user.id}> avait **${before}** point(s), il est maintenant à **0**.`]));
  }
};
