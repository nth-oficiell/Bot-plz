const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const store = require('../src/store');
const { container } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('count')
    .setDescription('Nombre de membres sauvegardes')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  execute: async i => {
    const rows = store.all();
    const now = Date.now() / 1000;
    const expired = rows.filter(r => !r.expires_at || r.expires_at <= now).length;
    return i.reply(container({
      title: 'Membres sauvegardes',
      body: `**Total :** ${rows.length}\n**Jetons expires :** ${expired} (rafraichis automatiquement lors de \`/restore\`)\n\nUtilise \`/restore\` sur ce serveur pour rajouter les membres sauvegardes.`
    }));
  }
};
