const { SlashCommandBuilder } = require('discord.js');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription('Afficher le serveur support du bot'),

  async execute(i) {
    return i.reply(ui.payload({
      title: `${ui.TITLE} Support`,
      body: 'Une question, un souci ou une suggestion ? Rejoins le serveur support.',
      rows: [ui.linkRow('Rejoindre le support', 'https://discord.gg/qc66WNmGfx')]
    }));
  }
};
