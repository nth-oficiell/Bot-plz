const { SlashCommandBuilder } = require('discord.js');
const { buildOnepageEmbed } = require('../utils/components.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('onepage')
    .setDescription('Afficher toutes les commandes du bot.'),

  async execute(interaction) {
    await interaction.reply(buildOnepageEmbed(interaction.client, 1));
  }
};
