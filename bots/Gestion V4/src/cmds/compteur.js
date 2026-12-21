const { PermissionFlagsBits: P } = require('discord.js');
const compteur = require('../compteur');

module.exports = [
  {
    name: 'compteur', description: 'Ouvrir le panneau des compteurs de salons', category: 'config', usage: '[panel]',
    execute: ctx => {
      if (!ctx.guild.ownerId || (ctx.guild.ownerId !== ctx.author.id && !ctx.can([P.Administrator]))) {
        return ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
      }
      if (ctx.args[0] && !['panel', 'panneau'].includes(ctx.args[0].toLowerCase())) {
        return ctx.fail(`Utilisation : \`${ctx.prefix}compteur panel\``);
      }
      return ctx.channel.send(compteur.render(ctx.guild));
    }
  }
];
