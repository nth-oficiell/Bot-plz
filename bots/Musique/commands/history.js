const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('history')
    .setDescription('Affiche les dernières musiques jouées')
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('history', i, client);
  },
};
