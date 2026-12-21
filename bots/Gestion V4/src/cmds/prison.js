const { PermissionFlagsBits: P } = require('discord.js');
const prison = require('../prison');
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

module.exports = [
  {
    name: 'prison', description: 'Ouvrir le panneau de configuration du système de prison', category: 'moderation',
    execute: ctx => {
      if (!ctx.guild.ownerId || (ctx.guild.ownerId !== ctx.author.id && !ctx.can([P.Administrator]))) return deny(ctx);
      return ctx.channel.send(prison.render(ctx.guild, ctx.author.id));
    }
  },
  {
    name: 'jail', description: 'Emprisonner un membre : il ne voit plus que le salon de prison', category: 'moderation', usage: '<@membre>',
    execute: async ctx => {
      if (!ctx.can([P.ModerateMembers], { mod: true })) return deny(ctx);
      return prison.jail(ctx.message, ctx.args);
    }
  },
  {
    name: 'unjail', description: 'Libérer un membre emprisonné et lui rendre ses rôles', category: 'moderation', usage: '<@membre>',
    execute: async ctx => {
      if (!ctx.can([P.ModerateMembers], { mod: true })) return deny(ctx);
      return prison.unjail(ctx.message, ctx.args);
    }
  }
];
