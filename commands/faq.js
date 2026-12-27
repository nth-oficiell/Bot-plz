const { SlashCommandBuilder } = require('discord.js');
const { text, sep, fit, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder().setName('faq').setDescription('Affiche une liste de questions fréquemment posées'),
  execute: i => i.reply(v2e([
    text('## Questions fréquentes'),
    sep(),
    // Relue à chaque fois : la FAQ se change depuis le site sans redémarrer.
    text(fit(require('../config').faq.map(f => `**${f.q}**\n${f.a}`), '\n\n') || 'Aucune question pour le moment.')
  ]))
};
