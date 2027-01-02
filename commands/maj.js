const { SlashCommandBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('maj')
    .setDescription('Écrire une annonce de mise à jour, ou modifier la dernière (owners)')
    .addBooleanOption(o => o.setName('modifier').setDescription('Modifier la dernière annonce au lieu d’en écrire une nouvelle')),
  execute: i => require('../utils/maj').command(i)
};
