const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const store = require('../src/store');
const { container } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('count')
    .setDescription('Nombre de membres sauvegardés')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  execute: async i => {
    const rows = store.all();
    const now = Date.now() / 1000;
    const expired = rows.filter(r => !r.expires_at || r.expires_at <= now).length;
    return i.reply(container({
      title: 'Membres sauvegardés',
      thumb: i.guild?.iconURL?.({ size: 256 }) || null,
      body: [`**Total :** ${rows.length}\n**Jetons expirés :** ${expired}\n-# Rafraîchis automatiquement lors de \`/restore\``, `Utilise \`/restore\` sur ce serveur pour rajouter les membres sauvegardés.`]
    }));
  }
};
