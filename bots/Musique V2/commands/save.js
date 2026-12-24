const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('save')
    .setDescription('Envoie la musique en cours en message privé')
    .setContexts(InteractionContextType.Guild),
  async execute(i, client) {
    return run('save', i, client);
  },
};
