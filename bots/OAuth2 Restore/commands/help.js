const { SlashCommandBuilder } = require('discord.js');
const { container, imageOf } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Afficher les commandes du bot'),
  execute: async i => i.reply(container({
    title: 'OAuth2 Restore',
    desc: 'Retrouve tes membres si ton serveur est recréé.',
    thumb: imageOf(i.client?.user),
    body: [
      [
        ['tuto [partie]', 'Configuration, utilisation et dépannage du bot'],
        ['verify', 'Autoriser le bot à te rajouter à un serveur'],
        ['restore [membre]', 'Rajouter les membres sauvegardés sur ce serveur (propriétaire du bot)'],
        ['count', 'Voir le nombre de membres sauvegardés (administrateur)'],
        ['forget', 'Supprimer tes données'],
        ['mybot', "Informations du bot et temps restant de l'abonnement"],
        ['support', 'Rejoindre le serveur support']
      ].map(([name, desc]) => `· **\`/${name}\`**\n-# └ **${desc}**`).join('\n'),
      '**Comment ça marche ?**\nChaque membre fait `/verify` une fois. Si le serveur est recréé, le propriétaire du bot l’ajoute puis lance `/restore`.'
    ]
  }))
};
