const { SlashCommandBuilder } = require('discord.js');
const { text, sep, v2 } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription('Afficher le serveur support'),

  execute: i => i.reply(v2([
    text('## Support'),
    sep(),
    text('Serveur support : https://discord.gg/qc66WNmGfx')
  ]))
};
