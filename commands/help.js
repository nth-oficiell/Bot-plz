const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, v2e } = require('../utils/ui');

const CATEGORIES = [
  ['Boutique', ['buybot', 'catalogue', 'renewbot', 'coupon', 'drop', 'calendrier']],
  ['Mes bots', ['mybots', 'bot', 'changetoken', 'recupbot', 'stats-bot']],
  ['Aide', ['help', 'faq', 'support', 'ticket', 'avis', 'site']],
];

module.exports = {
  data: new SlashCommandBuilder().setName('help').setDescription('Affiche la liste complète des commandes disponibles'),
  execute: (i, client) => {
    const names = [...client.commands.values()].map(c => c.data.name).filter(n => !['op', 'deop'].includes(n));
    const listed = new Set(CATEGORIES.flatMap(([, list]) => list));
    const groups = [...CATEGORIES, ['Gestion', names.filter(n => !listed.has(n)).sort()]]
      .map(([label, list]) => [label, list.filter(n => names.includes(n))])
      .filter(([, list]) => list.length);
    return i.reply(v2e([
      text(`## ${config.emojis.title} Commandes`),
      sep(),
      // Un bloc par catégorie : l'appli mobile n'affiche plus le formatage d'un bloc trop chargé.
      ...groups.map(([label, list]) => text(`__**${label}**__\n${list.map(n => `\`/${n}\``).join(' ')}`)),
    ]));
  },
};
