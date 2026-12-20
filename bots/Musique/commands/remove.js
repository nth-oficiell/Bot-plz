const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('remove')
    .setDescription("Retire une musique de la file")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('position').setDescription('Position dans la file').setMinValue(1).setRequired(true)),
  async execute(i, client) {
    return run('remove', i, client);
  },
};
