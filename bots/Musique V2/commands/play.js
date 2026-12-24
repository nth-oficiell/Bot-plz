const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription("Joue une musique ou l'ajoute à la file")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('recherche').setDescription('Titre, artiste ou lien').setRequired(true).setMaxLength(300)),
  async execute(i, client) {
    return run('play', i, client);
  },
};
