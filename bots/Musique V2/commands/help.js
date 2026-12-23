const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription("Affiche toutes les commandes")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('help', i, client);
  },
};
