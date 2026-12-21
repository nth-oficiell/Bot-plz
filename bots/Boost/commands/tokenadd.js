const { SlashCommandBuilder } = require('discord.js');
const tokens = require('../src/tokens');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tokenadd')
    .setDescription('Ajouter une liste de tokens au bot Boost')
    .addStringOption(o => o
      .setName('tokens')
      .setDescription('Tokens séparés par des espaces, virgules ou lignes')
      .setRequired(true)
      .setMaxLength(6000)),

  async execute(i, client, sub) {
    if (sub?.ownerId && i.user.id !== sub.ownerId) {
      return i.reply(ui.payload({
        title: 'Accès refusé',
        body: 'Seul le propriétaire du bot peut utiliser cette commande.',
        ephemeral: true
      }));
    }
    const raw = i.options.getString('tokens', true);
    const res = tokens.add(raw);
    const lines = [
      `**Tokens ajoutés :** ${res.added}`,
      `**Déjà présents :** ${res.duplicates}`,
      `**Ignorés (format invalide) :** ${res.invalid}`,
      `**Total enregistré :** ${res.total}`,
      '',
      'Lance les boosts avec `/boost serveur:<invitation ou ID> nombre:<n>`.'
    ];
    return i.reply(ui.payload({
      title: res.added ? 'Tokens ajoutés' : 'Aucun nouveau token',
      body: lines.join('\n'),
      ephemeral: true
    }));
  }
};
