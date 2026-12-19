const { SlashCommandBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription('Afficher le serveur support du bot'),
  execute: async i => i.reply({ content: 'Serveur support : https://discord.gg/qc66WNmGfx' }),
};
