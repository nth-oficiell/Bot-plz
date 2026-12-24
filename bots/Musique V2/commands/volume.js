const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('volume')
    .setDescription("Règle le volume")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('niveau').setDescription('Volume de 0 à 100').setMinValue(0).setMaxValue(100).setRequired(true)),
  async execute(i, client) {
    return run('volume', i, client);
  },
};
