const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('skip')
    .setDescription("Passe à la musique suivante")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('skip', i, client);
  },
};
