const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('shuffle')
    .setDescription("Mélange la file")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('shuffle', i, client);
  },
};
