const { SlashCommandBuilder } = require('discord.js');
const { text, sep, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder().setName('help').setDescription('Affiche la liste complète des commandes disponibles'),
  execute: (i, client) => i.reply(v2e([
    text('## Commandes disponibles'),
    sep(),
    text([...client.commands.values()].filter(c => c.data.name !== 'op').map(c => `- \`/${c.data.name}\` : ${c.data.description}`).join('\n'))
  ]))
};
