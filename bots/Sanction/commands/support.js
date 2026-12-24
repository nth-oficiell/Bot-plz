const { SlashCommandBuilder } = require('discord.js');
const { card, linkRow } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription('Afficher le serveur support du bot.'),

  async execute(interaction) {
    await interaction.reply(card({
      title: 'Support',
      body: 'Une question, un souci ou une suggestion ? Rejoins le serveur support.',
      rows: [linkRow('Rejoindre le support', 'https://discord.gg/qc66WNmGfx')],
    }));
  }
};
