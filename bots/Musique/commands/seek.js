const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('seek')
    .setDescription('Déplace la lecture à un moment précis de la musique')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('position').setDescription('Secondes (90) ou mm:ss (1:30)').setRequired(true).setMaxLength(10)),
  async execute(i, client) {
    return run('seek', i, client);
  },
};
