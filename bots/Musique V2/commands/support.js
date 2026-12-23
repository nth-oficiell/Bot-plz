const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription("Lien du serveur support")
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('support', i, client);
  },
};
