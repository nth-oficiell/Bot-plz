const { SlashCommandBuilder } = require('discord.js');
const ui = require('../src/ui');

function helpPayload(opts = {}) {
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
      '**Sauvegarde :** au choix, salons, paramètres, catégories, rôles, membres, bannis, émojis, stickers et messages (messages des salons et posts de forum).',
      '**Messages :** active l\'option « Message Content Intent » dans le Developer Portal du bot pour sauvegarder leur contenu.',
      '**Restauration :** pour chaque module sauvegardé, supprime l\'existant puis le recrée à l\'identique.',
      '**Tes sauvegardes sont liées à ton compte :** crée-les sur un serveur, restaure-les sur n\'importe quel autre.',
      '**Permission requise :** Gérer le serveur ou Administrateur.'
    ].join('\n');
  return ui.payload({ title: `${ui.TITLE} Ghost backup JS`, body, ...opts });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription("Afficher l'aide du bot de sauvegarde"),
  helpPayload,
  async execute(i) {
    return i.reply(helpPayload());
  }
};
