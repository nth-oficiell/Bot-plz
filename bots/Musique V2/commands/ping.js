const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription("Affiche la latence du bot")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('ping', i, client);
  },
};
