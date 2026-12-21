const { SlashCommandBuilder } = require('discord.js');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription("Afficher l'aide du bot de sauvegarde"),

  async execute(i) {
    const body = [
      '**Commandes :**',
      '`/backup creer [nom]` — créer une sauvegarde du serveur',
      '`/backup lister` — lister les sauvegardes',
      '`/backup info <id>` — afficher les détails d\'une sauvegarde',
      '`/backup restaurer <id> confirmer:true` — restaurer une sauvegarde',
      '`/backup supprimer <id>` — supprimer une sauvegarde',
      '`/backup exporter <id>` — exporter une sauvegarde en JSON',
      '`/backup importer <fichier> [nom]` — importer une sauvegarde JSON',
      '`/support` — afficher le serveur support',
      '`/ping` — afficher la latence du bot',
      '',
      '**Sauvegarde :** rôles, catégories, salons et permissions de rôles.',
      '**Restauration :** supprime tous les rôles et salons puis les recrée à l\'identique.',
      '**Permission requise :** Gérer le serveur ou Administrateur.'
    ].join('\n');
    return i.reply(ui.payload({ title: `${ui.TITLE} Ghost backup JS`, body }));
  }
};
