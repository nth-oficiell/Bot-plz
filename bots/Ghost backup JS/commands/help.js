const { SlashCommandBuilder } = require('discord.js');
const ui = require('../src/ui');

function helpPayload(opts = {}) {
  const { user, ...rest } = opts;
  const commands = [
    ['backup creer [nom]', 'Créer une sauvegarde du serveur'],
    ['backup lister', 'Lister les sauvegardes'],
    ['backup info <id>', "Afficher les détails d'une sauvegarde"],
    ['backup comparer <id>', 'Voir ce qui changerait, sans rien modifier'],
    ['backup restaurer <id> confirmer:true', 'Restaurer une sauvegarde'],
    ['backup supprimer <id>', 'Supprimer une sauvegarde'],
    ['backup exporter <id>', 'Exporter une sauvegarde en JSON'],
    ['backup importer <fichier> [nom]', 'Importer une sauvegarde JSON'],
    ['support', 'Afficher le serveur support'],
    ['ping', 'Afficher la latence du bot']
  ];
  return ui.payload({
    title: `${ui.TITLE} Ghost backup JS`,
    desc: 'Sauvegarde ton serveur et restaure-le quand tu veux.',
    thumb: ui.imageOf(user),
    body: [
      commands.map(([name, desc]) => `· **\`/${name}\`**\n-# └ **${desc}**`).join('\n'),
      [
        '**Sauvegarde :** au choix, salons, paramètres, catégories, rôles, membres, bannis, émojis, stickers et messages (messages des salons et posts de forum).',
        '**Messages :** active l\'option « Message Content Intent » dans le Developer Portal du bot pour sauvegarder leur contenu.',
        '**Restauration :** pour chaque module sauvegardé, supprime l\'existant puis le recrée à l\'identique.'
      ].join('\n'),
      [
        '**Tes sauvegardes sont liées à ton compte :** crée-les sur un serveur, restaure-les sur n\'importe quel autre.',
        '**Permission requise :** Gérer le serveur ou Administrateur.'
      ].join('\n')
    ],
    ...rest
  });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription("Afficher l'aide du bot de sauvegarde"),
  helpPayload,
  async execute(i) {
    return i.reply(helpPayload({ user: i.client?.user }));
  }
};
