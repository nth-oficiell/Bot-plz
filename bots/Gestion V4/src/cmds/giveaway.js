const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const { parseDuration, fmtDuration, resolveRole, resolveChannel } = require('../core');
const giveaway = require('../giveaway');
const panel = require('../giveawaypanel');

const MIN_MS = 10 * 1000;
const MAX_MS = 60 * 24 * 3600 * 1000;
const can = ctx => ctx.can([P.ManageMessages], { mod: true });
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

function resolveRef(ctx) {
  const ref = ctx.args[0];
  if (!ref) return null;
  return giveaway.find(ctx.guild.id, ref);
}

module.exports = [
  {
    name: 'giveaway', description: 'Ouvrir le panneau des giveaways ou en lancer un', category: 'giveaway',
    usage: '[durée gagnants lot [#salon] [@role]]',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      if (!ctx.args.length) return panel.open(ctx.message);
      const durationMs = parseDuration(ctx.args[0]);
      if (!durationMs) return ctx.fail(`Utilisation : \`${ctx.prefix}giveaway <durée> <gagnants> <lot> [#salon] [@role]\` (ex : \`${ctx.prefix}giveaway 1h 1 Nitro\`).`);
      if (durationMs < MIN_MS) return ctx.fail('La durée minimale est de 10 secondes.');
      if (durationMs > MAX_MS) return ctx.fail('La durée maximale est de 60 jours.');
      const winnersCount = Number(ctx.args[1]);
      if (!Number.isInteger(winnersCount) || winnersCount < 1 || winnersCount > 20) return ctx.fail('Le nombre de gagnants doit être entre 1 et 20.');
      const rest = ctx.args.slice(2);
      let channel = null;
      let role = null;
      while (rest.length > 1) {
        const last = rest[rest.length - 1];
        if (!channel && (/^<#\d+>$/.test(last) || /^\d{17,20}$/.test(last))) {
          const ch = resolveChannel(ctx.guild, last, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
          if (ch) { channel = ch; rest.pop(); continue; }
        }
        if (!role && (/^<@&\d+>$/.test(last) || /^\d{17,20}$/.test(last))) {
          const r = resolveRole(ctx.guild, last);
          if (r) { role = r; rest.pop(); continue; }
        }
        break;
      }
      const prize = rest.join(' ').trim().slice(0, 100);
      if (!prize) return ctx.fail(`Utilisation : \`${ctx.prefix}giveaway <durée> <gagnants> <lot> [#salon] [@role]\``);
      const target = channel || ctx.channel;
      if (!target?.isTextBased?.()) return ctx.fail('Salon invalide.');
      const me = ctx.guild.members.me;
      if (me && typeof target.permissionsFor === 'function' && !target.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages])) {
        return ctx.fail(`Je ne peux pas envoyer de messages dans <#${target.id}>.`);
      }
      const gw = await giveaway.create({ guildId: ctx.guild.id, user: ctx.author, client: ctx.client }, {
        channel: target, prize, durationMs, winnersCount, roleId: role?.id
      });
      return ctx.ok('Giveaway lancé', `**${gw.prize}** dans <#${target.id}>\n**Durée :** ${fmtDuration(durationMs)} · **Gagnants :** ${winnersCount}\n**ID :** \`${gw.id}\`\n${giveaway.link(gw)}`);
    }
  },
  {
    name: 'end', description: 'Terminer un giveaway maintenant', category: 'giveaway', usage: '<id ou lien du giveaway>',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const gw = resolveRef(ctx);
      if (!gw) return ctx.fail(`Giveaway introuvable. Utilisation : \`${ctx.prefix}end <id du giveaway>\` (voir \`${ctx.prefix}list\`).`);
      if (gw.ended) return ctx.fail('Ce giveaway est déjà terminé.');
      const done = await giveaway.endGiveaway(ctx.client, gw);
      if (!done) return ctx.fail('Impossible de terminer ce giveaway pour le moment.');
      return ctx.ok('Giveaway terminé', `**${gw.prize}** a été terminé.${gw.gone ? `\nSon ${gw.gone} avait été supprimé : l’organisateur est prévenu en message privé.` : ''}`);
    }
  },
  {
    name: 'pause', description: 'Mettre un giveaway en pause', category: 'giveaway', usage: '<id du giveaway>',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const gw = resolveRef(ctx);
      if (!gw) return ctx.fail(`Giveaway introuvable. Utilisation : \`${ctx.prefix}pause <id du giveaway>\`.`);
      try {
        await giveaway.pause(ctx.client, gw);
        return ctx.ok('Giveaway en pause', `**${gw.prize}** est en pause. Temps restant : ${fmtDuration(gw.remaining)}.`);
      } catch (e) { return ctx.fail(e.message); }
    }
  },
  {
    name: 'unpause', description: 'Reprendre un giveaway en pause', category: 'giveaway', usage: '<id du giveaway>',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const gw = resolveRef(ctx);
      if (!gw) return ctx.fail(`Giveaway introuvable. Utilisation : \`${ctx.prefix}unpause <id du giveaway>\`.`);
      try {
        await giveaway.unpause(ctx.client, gw);
        return ctx.ok('Giveaway repris', `**${gw.prize}** reprend, fin <t:${Math.floor(gw.endAt / 1000)}:R>.`);
      } catch (e) { return ctx.fail(e.message); }
    }
  },
  {
    name: 'reroll', description: 'Tirer de nouveaux gagnants pour un giveaway terminé', category: 'giveaway', usage: '<id du giveaway> [gagnants]',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const gw = resolveRef(ctx);
      if (!gw) return ctx.fail(`Giveaway introuvable. Utilisation : \`${ctx.prefix}reroll <id du giveaway> [gagnants]\`.`);
      if (!gw.ended) return ctx.fail(`Ce giveaway n'est pas encore terminé. Utilise \`${ctx.prefix}end ${gw.id}\` d'abord.`);
      const count = ctx.args[1] ? Number(ctx.args[1]) : undefined;
      if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > 20)) return ctx.fail('Le nombre de gagnants doit être entre 1 et 20.');
      try {
        const winners = await giveaway.reroll(ctx.client, gw, count);
        return ctx.ok('Nouveau tirage', winners.length ? `${winners.length} nouveau(x) gagnant(s) tiré(s) pour **${gw.prize}**.` : 'Aucun autre participant valide.');
      } catch (e) { return ctx.fail(e.message); }
    }
  },
  {
    name: 'list', description: 'Lister les giveaways en cours du serveur', category: 'giveaway',
    execute: ctx => {
      if (!can(ctx)) return deny(ctx);
      const items = giveaway.list(ctx.guild.id).filter(g => !g.ended);
      if (!items.length) return ctx.note('Giveaways en cours', 'Aucun giveaway en cours.');
      const lines = items.slice(0, 20).map(g => {
        const when = g.paused ? `en pause (${fmtDuration(g.remaining)} restantes)` : `fin <t:${Math.floor(g.endAt / 1000)}:R>`;
        return `• **${g.prize}** · ${when} · <#${g.channelId}> · ${g.participants.length} participant(s) · ${g.winnersCount} gagnant(s)\n└ ID \`${g.id}\` · ${giveaway.link(g)}`;
      });
      if (items.length > 20) lines.push(`… et ${items.length - 20} autre(s).`);
      return ctx.note(`Giveaways en cours (${items.length})`, lines.join('\n'));
    }
  }
];
