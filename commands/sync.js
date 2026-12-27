const { SlashCommandBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('sync')
    .setDescription('Synchroniser le code depuis GitHub et redémarrer seulement les bots modifiés (owners)'),
  execute: i => require('../utils/sync').reply(i, '/sync')
};
