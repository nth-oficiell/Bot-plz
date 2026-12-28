const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('back')
    .setDescription('Revient à la musique précédente')
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('back', i, client);
  },
};
