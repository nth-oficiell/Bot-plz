const { SlashCommandBuilder } = require('discord.js');
const { track } = require('../utils/db');
const prevnames = require('../utils/prevnames');
const { text, sep, ts, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('prevnames')
    .setDescription("Affiche l'historique des pseudos d'un utilisateur")
    .addUserOption(o => o.setName('utilisateur').setDescription('Utilisateur (vous par défaut)')),
  execute: i => {
    const user = i.options.getUser('utilisateur') ?? i.user;
    track(user);
    const h = prevnames.get(user.id).slice().reverse();
    const lines = h.map((x, k) => `- \`${x.name}\` : <t:${ts(x.at)}:R>${k === 0 ? ' *(actuel)*' : ''}`).join('\n');
    return i.reply(v2e([text(`## Pseudos de ${user.username}`), sep(), text(lines || '*Aucun historique.*')]));
  }
};
