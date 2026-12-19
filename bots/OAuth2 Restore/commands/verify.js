const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const botconfig = require('../src/botconfig');
const { ready, authUrl } = require('../src/oauth');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Autoriser le bot a te reajouter si le serveur est recree'),
  execute: async i => {
    const cfg = botconfig.get();
    const err = ready(cfg);
    if (err) return i.reply({ content: '❌ ' + err, flags: MessageFlags.Ephemeral });
    return i.reply({
      content:
        `Clique ici pour autoriser : ${authUrl(cfg)}\n` +
        "Tu autorises uniquement ton identite et le fait d'etre reajoute a un serveur. " +
        'Tu peux annuler a tout moment avec `/forget`.',
      flags: MessageFlags.Ephemeral,
    });
  },
};
