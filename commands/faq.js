const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder().setName('faq').setDescription('Affiche une liste de questions fréquemment posées'),
  execute: i => i.reply(v2e([
    text('## Questions fréquentes'),
    sep(),
    text(config.faq.map(f => `**${f.q}**\n${f.a}`).join('\n\n'))
  ]))
};
