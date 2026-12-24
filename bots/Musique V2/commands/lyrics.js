const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lyrics')
    .setDescription('Affiche les paroles de la musique en cours')
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('lyrics', i, client);
  },
};
