const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('resume')
    .setDescription("Reprend la lecture")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('resume', i, client);
  },
};
