const { SlashCommandBuilder } = require('discord.js');
const { container } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Afficher les commandes du bot'),
  execute: async i => i.reply(container({
    title: 'Commandes',
    body: [
      '- `/tuto [partie]` : configuration, utilisation et depannage du bot',
      '- `/verify` : autoriser le bot a te rajouter a un serveur',
      '- `/restore [membre]` : rajouter les membres sauvegardes sur ce serveur (administrateur)',
      '- `/count` : voir le nombre de membres sauvegardes (administrateur)',
      '- `/forget` : supprimer tes donnees',
      '- `/mybot` : informations du bot et temps restant de l\'abonnement',
      '- `/support` : rejoindre le serveur support',
      '',
      '**Comment ca marche :** chaque membre fait `/verify` une fois. Si le serveur est recree, un administrateur ajoute le bot puis lance `/restore`.'
    ].join('\n')
  }))
};
