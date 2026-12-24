const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('queue')
    .setDescription("Affiche la file d'attente")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('queue', i, client);
  },
};
