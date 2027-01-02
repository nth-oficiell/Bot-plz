// Qui peut quoi : 3 owner du bot, 2 gérant (administrateur, « Gérer le serveur » ou rôle gérant), 1 équipe, 0 tout le monde.
const { PermissionFlagsBits: P } = require('discord.js');
const reglages = require('./reglages');

function rank(ctx) {
  const id = ctx.user?.id || ctx.member?.id, g = reglages.get(ctx.guild.id), has = ids => (ids || []).some(r => ctx.member?.roles?.cache?.has(r));
  if (ctx.client?.botOwner?.(id)) return 3;
  if (id === ctx.guild.ownerId || ctx.member?.permissions?.has?.(P.Administrator) || ctx.member?.permissions?.has?.(P.ManageGuild) || has(g.gerants)) return 2;
  return has(g.equipe) ? 1 : 0;
}
module.exports = { rank };
