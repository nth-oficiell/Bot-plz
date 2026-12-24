const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const E = require('../src/event');

module.exports = {
  data: new SlashCommandBuilder().setName('addpoints').setDescription('Ajouter des points à un membre')
    .setContexts(InteractionContextType.Guild)
    .addUserOption(o => o.setName('user').setDescription('Le membre').setRequired(true))
    .addIntegerOption(o => o.setName('montant').setDescription('Nombre de points').setRequired(true).setMinValue(1).setMaxValue(1000)),
  async execute(i, client, sub) {
    if (!E.isOwner(i.user.id, sub)) return i.reply(E.secret([`## ${E.EMO.erreur} Refusé`, 'Réservé au propriétaire du bot.']));
    const user = i.options.getUser('user');
    if (user.bot) return i.reply(E.secret([`## ${E.EMO.erreur} Refusé`, 'Un bot ne peut pas avoir de points.']));
    const g = E.guild(i.guildId);
    const amount = i.options.getInteger('montant');
    g.points[user.id] = (g.points[user.id] || 0) + amount;
    E.save();
    await i.reply(E.secret([`## ${E.EMO.succes} Points ajoutés`, `**+${amount}** pour <@${user.id}>. Total : **${g.points[user.id]}**.`]));
  }
};
