const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('search')
    .setDescription('Cherche plusieurs résultats et choisis celui à jouer')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('recherche').setDescription('Titre ou artiste').setRequired(true).setMaxLength(300)),
  async execute(i, client) {
    return run('search', i, client);
  },
};
