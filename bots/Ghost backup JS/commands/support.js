const { SlashCommandBuilder } = require('discord.js');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription('Afficher le serveur support du bot'),

  async execute(i) {
    return i.reply(ui.payload({
      title: `${ui.TITLE} Support`,
      body: 'Serveur support : https://discord.gg/qc66WNmGfx'
    }));
  }
};
