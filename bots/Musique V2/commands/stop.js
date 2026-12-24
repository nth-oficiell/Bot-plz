const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('stop')
    .setDescription("Arrête la musique et déconnecte le bot")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('stop', i, client);
  },
};
