const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('nowplaying')
    .setDescription("Affiche la musique en cours")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('nowplaying', i, client);
  },
};
