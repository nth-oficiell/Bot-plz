const { SlashCommandBuilder } = require('discord.js');
const { container, row, linkButton } = require('../src/ui');

const SUPPORT_URL = 'https://discord.gg/qc66WNmGfx';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription('Afficher le serveur support du bot'),
  execute: async i => i.reply(container({
    title: 'Support',
    body: `Une question, un souci ou une suggestion ? Rejoins le serveur support.\n${SUPPORT_URL}`,
    rows: [row(linkButton('Rejoindre le support', SUPPORT_URL))]
  }))
};
