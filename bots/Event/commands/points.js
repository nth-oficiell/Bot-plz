const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const E = require('../src/event');

module.exports = {
  data: new SlashCommandBuilder().setName('points').setDescription('Voir tes points').setContexts(InteractionContextType.Guild),
  execute: i => i.reply(E.secret([`## ${E.EMO.point} Tes points`, `**${E.guild(i.guildId).points[i.user.id] || 0}** point(s). Un tour de roue coûte ${E.conf(i.guildId).cost}.`]))
};
