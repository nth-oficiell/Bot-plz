const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('pause')
    .setDescription("Met la lecture en pause")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('pause', i, client);
  },
};
