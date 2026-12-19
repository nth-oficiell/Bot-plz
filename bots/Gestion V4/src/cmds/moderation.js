const { ChannelType, PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const {
  COLORS, store, payload, resolveRole, resolveChannel, resolveMember, resolveUser, parseId,
  parseDuration, fmtDuration, UserError
} = require('../core');
const logs = require('../logs');
const snipe = require('../snipe');
const tempbans = require('../tempbans');

const can = (ctx, perm = P.ModerateMembers) => ctx.can([perm], { mod: true });
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

async function logAction(ctx, type, targetLabel, targetId, reason) {
  await logs.record(ctx.guild, {
    type, userId: targetId, moderatorId: ctx.author.id, reason: reason || '',
    title: `Modération : ${type}`,
    body: `**Action :** ${type}\n**Membre :** ${targetLabel}\n**Modérateur :** <@${ctx.author.id}>\n**Raison :** ${reason || 'Aucune raison fournie.'}`,
    color: COLORS.yellow
  });
}

function warningList(guildId) {
  const cur = store.peek(guildId, 'warnings') || {};
  return cur && typeof cur === 'object' ? structuredClone(cur) : {};
}

function muteRoleId(guildId) {
  return store.peek(guildId, 'muterole')?.roleId || null;
}

async function doMute(ctx, rawDuration) {
  const member = await resolveMember(ctx, ctx.args[0]);
  const ms = parseDuration(rawDuration);
  if (!ms || ms < 1000) throw new UserError('Durée invalide. Exemples : `10m`, `2h`, `1j`.');
  if (ms > 28 * 24 * 60 * 60 * 1000) throw new UserError("La durée maximale d'un mute est de 28 jours.");
  if (!member.moderatable) return ctx.fail("Je ne peux pas mute ce membre (rôle trop haut ou permissions insuffisantes).");
  const reason = ctx.args.slice(2).join(' ').slice(0, 500) || 'Mute';
  let roleNote = '';
  const rid = muteRoleId(ctx.guild.id);
  if (rid) {
    const role = ctx.guild.roles.cache.get(rid);
    if (role && role.editable && !role.managed) {
      await member.roles.add(role, reason).catch(() => {});
      roleNote = ` + <@&${role.id}>`;
    }
  }
  await member.timeout(ms, reason);
  await logAction(ctx, 'Mute', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, `${reason} (${fmtDuration(ms)})`);
  return ctx.ok('Membre mute', `**Membre :** <@${member.id}>\n**Durée :** \`${fmtDuration(ms)}\`${roleNote}\n**Raison :** ${reason}`);
}

async function bulkPurge(ctx, limit, filterFn, label) {
  if (!can(ctx, P.ManageMessages)) return deny(ctx);
  if (typeof ctx.channel.bulkDelete !== 'function') return ctx.fail('Cette commande ne fonctionne que dans un salon textuel.');
  const n = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
  const messages = await ctx.channel.messages.fetch({ limit: n });
  const filtered = filterFn ? messages.filter(filterFn) : messages;
  if (!filtered.size) return ctx.fail('Aucun message à supprimer.');
  const deleted = await ctx.channel.bulkDelete(filtered, true).catch(e => { ctx.fail(`Suppression impossible : ${e.message}`); return null; });
  if (!deleted) return;
  return ctx.ok('Messages supprimés', `${deleted.size} message(s) ${label || ''}supprimé(s).`);
}

module.exports = [
  {
    name: 'ban', description: 'Bannir un membre du serveur', category: 'moderation', perms: [P.BanMembers], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.BanMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.bannable) return ctx.fail("Je ne peux pas bannir ce membre (rôle trop haut ou permissions insuffisantes).");
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Bannissement';
      await ctx.guild.members.ban(member.id, { reason });
      tempbans.cancel(ctx.guild.id, member.id);
      await logAction(ctx, 'Ban', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Membre banni', `**Membre :** ${member.user.tag} (\`${member.id}\`)\n**Raison :** ${reason}`);
    }
  },
  {
    name: 'tempban', description: 'Bannir temporairement un membre', category: 'moderation', perms: [P.BanMembers], mod: true, usage: '<@membre> <durée> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.BanMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      const ms = parseDuration(ctx.args[1]);
      if (!ms || ms < 60000) throw new UserError('Durée invalide. Exemples : `10m`, `2h`, `1j` (minimum 1 minute).');
      if (ms > 24 * 24 * 60 * 60 * 1000) throw new UserError('La durée maximale d\'un tempban est de 24 jours.');
      if (!member.bannable) return ctx.fail("Je ne peux pas bannir ce membre (rôle trop haut ou permissions insuffisantes).");
      const reason = ctx.args.slice(2).join(' ').slice(0, 500) || 'Bannissement temporaire';
      await ctx.guild.members.ban(member.id, { reason });
      tempbans.schedule(ctx.client, ctx.guild.id, member.id, Date.now() + ms, reason);
      await logAction(ctx, 'Tempban', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, `${reason} (${fmtDuration(ms)})`);
      return ctx.ok('Membre banni temporairement', `**Membre :** ${member.user.tag} (\`${member.id}\`)\n**Durée :** \`${fmtDuration(ms)}\`\n**Raison :** ${reason}`);
    }
  },
  {
    name: 'softban', description: 'Bannir puis débannir immédiatement pour supprimer les messages', category: 'moderation', perms: [P.BanMembers], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.BanMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.bannable) return ctx.fail("Je ne peux pas softban ce membre.");
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Softban';
      await ctx.guild.members.ban(member.id, { deleteMessageSeconds: 7 * 86400, reason });
      await ctx.guild.members.unban(member.id, `Softban : ${reason}`).catch(() => {});
      await logAction(ctx, 'Softban', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Membre softban', `**Membre :** ${member.user.tag}\nSes messages des 7 derniers jours ont été supprimés.`);
    }
  },
  {
    name: 'unban', description: 'Débannir un utilisateur par son identifiant', category: 'moderation', perms: [P.BanMembers], mod: true, usage: '<id|@user> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.BanMembers)) return deny(ctx);
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail('Utilisation : `+unban <id> [raison]`');
      const ban = await ctx.guild.bans.fetch(id).catch(() => null);
      if (!ban) return ctx.fail("Cet utilisateur n'est pas banni.");
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Débannissement';
      await ctx.guild.members.unban(id, reason);
      tempbans.cancel(ctx.guild.id, id);
      await logAction(ctx, 'Unban', `${ban.user.tag} (\`${id}\`)`, id, reason);
      return ctx.ok('Utilisateur débanni', `**Utilisateur :** ${ban.user.tag} (\`${id}\`)\n**Raison :** ${reason}`);
    }
  },
  {
    name: 'kick', description: 'Expulser un membre du serveur', category: 'moderation', perms: [P.KickMembers], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.KickMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.kickable) return ctx.fail("Je ne peux pas expulser ce membre (rôle trop haut ou permissions insuffisantes).");
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Expulsion';
      await member.kick(reason);
      await logAction(ctx, 'Kick', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Membre expulsé', `**Membre :** ${member.user.tag} (\`${member.id}\`)\n**Raison :** ${reason}`);
    }
  },
  {
    name: 'mute', description: 'Mute un membre pendant une durée', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@membre> [durée] [raison]',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const second = ctx.args[1];
      const parsed = second ? parseDuration(second) : null;
      if (parsed) return doMute(ctx, second);
      const member = await resolveMember(ctx, ctx.args[0]);
      const ms = 60 * 60 * 1000;
      if (!member.moderatable) return ctx.fail("Je ne peux pas mute ce membre.");
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Mute';
      let roleNote = '';
      const rid = muteRoleId(ctx.guild.id);
      if (rid) {
        const role = ctx.guild.roles.cache.get(rid);
        if (role && role.editable && !role.managed) {
          await member.roles.add(role, reason).catch(() => {});
          roleNote = ` + <@&${role.id}>`;
        }
      }
      await member.timeout(ms, reason);
      await logAction(ctx, 'Mute', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, `${reason} (${fmtDuration(ms)})`);
      return ctx.ok('Membre mute', `**Membre :** <@${member.id}>\n**Durée :** \`${fmtDuration(ms)}\`${roleNote}\n**Raison :** ${reason}`);
    }
  },
  {
    name: 'unmute', description: 'Retirer le mute d\'un membre', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Unmute';
      if (member.isCommunicationDisabled?.()) await member.timeout(null, reason).catch(() => {});
      const rid = muteRoleId(ctx.guild.id);
      if (rid && member.roles.cache.has(rid)) await member.roles.remove(rid, reason).catch(() => {});
      await logAction(ctx, 'Unmute', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Membre unmute', `**Membre :** <@${member.id}>\n**Raison :** ${reason}`);
    }
  },
  {
    name: 'warn', description: 'Avertir un membre', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@membre> <raison>',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0], { hierarchy: false });
      const reason = ctx.args.slice(1).join(' ').slice(0, 500);
      if (!reason) return ctx.fail('Utilisation : `+warn <@membre> <raison>`');
      const all = warningList(ctx.guild.id);
      const list = Array.isArray(all[member.id]) ? all[member.id] : [];
      const warn = { id: Math.random().toString(36).slice(2, 7).toUpperCase(), reason, by: ctx.author.id, at: Date.now() };
      list.push(warn);
      all[member.id] = list;
      store.set(ctx.guild.id, 'warnings', all);
      await member.send(payload({ title: 'Avertissement', body: `Tu as reçu un avertissement sur **${ctx.guild.name}**.\n**Raison :** ${reason}\n**Total :** ${list.length} avertissement(s)`, color: COLORS.yellow })).catch(() => {});
      await logAction(ctx, 'Warn', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Avertissement enregistré', `**Membre :** <@${member.id}>\n**Raison :** ${reason}\n**Total :** ${list.length}`);
    }
  },
  {
    name: 'warnings', description: 'Afficher les avertissements d\'un membre', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '[@membre]',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const user = ctx.args[0] ? await resolveUser(ctx.client, ctx.args[0]) : ctx.author;
      const list = warningList(ctx.guild.id)[user.id] || [];
      if (!list.length) return ctx.note(`Avertissements de ${user.username}`, '*Aucun avertissement.*');
      return ctx.note(`Avertissements de ${user.username} (${list.length})`, list.map((w, n) => `**${n + 1}.** ${w.reason} — <@${w.by}> <t:${Math.floor(w.at / 1000)}:R>`).join('\n').slice(0, 3900));
    }
  },
  {
    name: 'unwarn', description: 'Retirer un avertissement à un membre', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@membre> <numéro>',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const user = ctx.args[0] ? await resolveUser(ctx.client, ctx.args[0]) : null;
      const n = Number(ctx.args[1]);
      if (!user || !Number.isInteger(n) || n < 1) return ctx.fail('Utilisation : `+unwarn <@membre> <numéro>`');
      const all = warningList(ctx.guild.id);
      const list = Array.isArray(all[user.id]) ? all[user.id] : [];
      if (!list.length) return ctx.fail("Ce membre n'a aucun avertissement.");
      if (n > list.length) return ctx.fail(`Numéro invalide (le membre a ${list.length} avertissement(s)).`);
      const [removed] = list.splice(n - 1, 1);
      all[user.id] = list;
      store.set(ctx.guild.id, 'warnings', all);
      return ctx.ok('Avertissement retiré', `**Membre :** <@${user.id}>\n**Retiré :** ${removed.reason}\n**Restants :** ${list.length}`);
    }
  },
  {
    name: 'clearwarnings', description: 'Supprimer tous les avertissements d\'un membre', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@membre>',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      const user = ctx.args[0] ? await resolveUser(ctx.client, ctx.args[0]) : null;
      if (!user) return ctx.fail('Utilisation : `+clearwarnings <@membre>`');
      const all = warningList(ctx.guild.id);
      const count = (all[user.id] || []).length;
      delete all[user.id];
      store.set(ctx.guild.id, 'warnings', all);
      return ctx.ok('Avertissements supprimés', `**Membre :** <@${user.id}>\n**Avertissements supprimés :** ${count}`);
    }
  },
  {
    name: 'modlogs', description: 'Afficher l\'historique des actions de modération', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '[@membre]',
    execute: async ctx => {
      if (!can(ctx)) return deny(ctx);
      let id = ctx.args[0] ? parseId(ctx.args[0]) : null;
      if (ctx.args[0] && !id) {
        const m = await resolveMember(ctx, ctx.args[0], { hierarchy: false }).catch(() => null);
        if (m) id = m.id;
      }
      const entries = logs.getModLogs(ctx.guild.id, id).slice(0, 15);
      if (!entries.length) return ctx.note('Historique de modération', '*Aucune action enregistrée.*');
      return ctx.note(`Historique de modération (${entries.length})`, entries.map(e =>
        `- <t:${Math.floor(e.at / 1000)}:R> · **${e.type}**${e.moderatorId ? ` par <@${e.moderatorId}>` : ''}${e.userId ? ` → <@${e.userId}>` : ''}${e.reason ? ` : ${e.reason}` : ''}`
      ).join('\n').slice(0, 3900));
    }
  },
  {
    name: 'banlist', description: 'Afficher la liste des utilisateurs bannis', category: 'moderation', perms: [P.BanMembers], mod: true,
    execute: async ctx => {
      if (!can(ctx, P.BanMembers)) return deny(ctx);
      const bans = await ctx.guild.bans.fetch().catch(() => null);
      if (!bans) return ctx.fail("Impossible de récupérer la liste des bannis.");
      const list = bans.first(50) || [];
      const lines = list.map(b => `- **${b.user.tag}** (\`${b.user.id}\`)${b.reason ? ` : ${b.reason}` : ''}`);
      return ctx.note(`Bannis (${bans.size})`, lines.join('\n').slice(0, 3900) || '*Aucun utilisateur banni.*');
    }
  },
  {
    name: 'baninfo', description: 'Afficher les informations d\'un bannissement', category: 'moderation', perms: [P.BanMembers], mod: true, usage: '<id|@membre>',
    execute: async ctx => {
      if (!can(ctx, P.BanMembers)) return deny(ctx);
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail('Utilisation : `+baninfo <id|@membre>`');
      const ban = await ctx.guild.bans.fetch(id).catch(() => null);
      if (!ban) return ctx.fail("Cet utilisateur n'est pas banni.");
      return ctx.note('Informations du bannissement', [
        `**Utilisateur :** ${ban.user.tag} (\`${ban.user.id}\`)`,
        `**Raison :** ${ban.reason || '*Aucune raison*'}`
      ].join('\n'));
    }
  },
  {
    name: 'mutedlist', description: 'Lister les membres actuellement mute', category: 'moderation', perms: [P.ModerateMembers], mod: true,
    execute: ctx => {
      if (!can(ctx)) return deny(ctx);
      const rid = muteRoleId(ctx.guild.id);
      const members = ctx.guild.members.cache.filter(m => m.isCommunicationDisabled?.() || (rid && m.roles.cache.has(rid)));
      const lines = members.first(50).map(m => {
        const until = m.communicationDisabledUntilTimestamp;
        return `- <@${m.id}> (\`${m.user.tag}\`)${until ? ` · fin <t:${Math.floor(until / 1000)}:R>` : ''}`;
      });
      return ctx.note(`Membres mute (${members.size})`, lines.join('\n') || '*Aucun membre mute actuellement.*');
    }
  },
  {
    name: 'clear', description: 'Supprimer les N derniers messages du salon', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '<nombre 1-100>',
    execute: async ctx => {
      const n = parseInt(ctx.args[0], 10);
      if (!Number.isInteger(n) || n < 1 || n > 100) return ctx.fail('Utilisation : `+clear <nombre entre 1 et 100>`');
      return bulkPurge(ctx, n, null, '');
    }
  },
  {
    name: 'purge', description: 'Supprimer les messages envoyés après un message donné', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '<id_message>',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const id = ctx.args[0];
      if (!/^\d{17,20}$/.test(id || '')) return ctx.fail('Utilisation : `+purge <id_message>`');
      if (typeof ctx.channel.bulkDelete !== 'function') return ctx.fail('Cette commande ne fonctionne que dans un salon textuel.');
      const target = await ctx.channel.messages.fetch(id).catch(() => null);
      if (!target) return ctx.fail('Message introuvable dans ce salon.');
      const messages = await ctx.channel.messages.fetch({ limit: 100 });
      const filtered = messages.filter(m => m.createdTimestamp > target.createdTimestamp);
      if (!filtered.size) return ctx.fail('Aucun message plus récent à supprimer.');
      const deleted = await ctx.channel.bulkDelete(filtered, true).catch(e => { ctx.fail(`Suppression impossible : ${e.message}`); return null; });
      if (deleted) return ctx.ok('Messages supprimés', `${deleted.size} message(s) supprimé(s) après ce message.`);
    }
  },
  {
    name: 'purgebots', description: 'Supprimer les messages des bots dans le salon', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '[nombre]',
    execute: ctx => bulkPurge(ctx, ctx.args[0], m => m.author?.bot, 'de bot ')
  },
  {
    name: 'purgeuser', description: 'Supprimer les messages d\'un membre dans le salon', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '<@membre> [nombre]',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail('Utilisation : `+purgeuser <@membre> [nombre]`');
      return bulkPurge(ctx, ctx.args[1], m => m.author?.id === id, `de <@${id}> `);
    }
  },
  {
    name: 'purgeliens', description: 'Supprimer les messages contenant des liens', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '[nombre]',
    execute: ctx => bulkPurge(ctx, ctx.args[0], m => /(https?:\/\/|www\.|discord\.(gg|com\/invite|me)\/)\S+/i.test(m.content || ''), 'avec lien ')
  },
  {
    name: 'purgefiles', description: 'Supprimer les messages contenant des pièces jointes', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '[nombre]',
    execute: ctx => bulkPurge(ctx, ctx.args[0], m => (m.attachments?.size || 0) > 0, 'avec fichier ')
  },
  {
    name: 'purgeembeds', description: 'Supprimer les messages contenant un embed', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '[nombre]',
    execute: ctx => bulkPurge(ctx, ctx.args[0], m => (m.embeds?.length || 0) > 0, 'avec embed ')
  },
  {
    name: 'purgecontains', description: 'Supprimer les messages contenant un texte', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '<texte> [nombre]',
    execute: ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const words = ctx.args.slice();
      let count = 50;
      if (words.length > 1 && /^\d{1,3}$/.test(words[words.length - 1])) count = words.pop();
      const needle = words.join(' ').toLowerCase();
      if (!needle) return ctx.fail('Utilisation : `+purgecontains <texte> [nombre]`');
      return bulkPurge(ctx, count, m => (m.content || '').toLowerCase().includes(needle), `contenant « ${needle.slice(0, 30)} » `);
    }
  },
  {
    name: 'slowmode', description: 'Définir le mode lent d\'un salon', category: 'moderation', perms: [P.ManageChannels], mod: true, usage: '<secondes> [#salon]',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const sec = Number(ctx.args[0]);
      if (!Number.isInteger(sec) || sec < 0 || sec > 21600) return ctx.fail('Utilisation : `+slowmode <secondes 0-21600> [#salon]`');
      const ch = ctx.args[1] ? resolveChannel(ctx.guild, ctx.args[1], [ChannelType.GuildText, ChannelType.GuildAnnouncement]) : ctx.channel;
      if (!ch || typeof ch.setRateLimitPerUser !== 'function') return ctx.fail('Salon textuel introuvable.');
      await ch.setRateLimitPerUser(sec, `Mode lent par ${ctx.author.tag}`);
      return ctx.ok('Mode lent mis à jour', `**Salon :** <#${ch.id}>\n**Délai :** ${sec === 0 ? 'désactivé' : `${sec}s`}`);
    }
  },
  {
    name: 'lock', description: 'Empêcher @everyone d\'écrire dans un salon', category: 'moderation', perms: [P.ManageChannels], mod: true, usage: '[#salon] [raison]',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      let idx = 0;
      let ch = ctx.args[0] ? resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice]) : null;
      if (ch) idx = 1; else ch = ctx.channel;
      const reason = ctx.args.slice(idx).join(' ').slice(0, 500) || 'Verrouillage du salon';
      await ch.permissionOverwrites.edit(ctx.guild.id, { SendMessages: false }, { reason });
      return ctx.ok('Salon verrouillé', `<#${ch.id}> est maintenant fermé à l'écriture pour @everyone.`);
    }
  },
  {
    name: 'unlock', description: 'Autoriser de nouveau @everyone à écrire dans un salon', category: 'moderation', perms: [P.ManageChannels], mod: true, usage: '[#salon]',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const ch = ctx.args[0] ? resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice]) : ctx.channel;
      if (!ch) return ctx.fail('Salon introuvable.');
      await ch.permissionOverwrites.edit(ctx.guild.id, { SendMessages: null }, { reason: `Déverrouillage par ${ctx.author.tag}` });
      return ctx.ok('Salon déverrouillé', `<#${ch.id}> est de nouveau ouvert à l'écriture.`);
    }
  },
  {
    name: 'lockall', description: 'Verrouiller tous les salons textuels du serveur', category: 'moderation', perms: [P.ManageChannels], mod: true,
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const channels = ctx.guild.channels.cache.filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement);
      let done = 0;
      for (const ch of channels.values()) {
        if (await ch.permissionOverwrites.edit(ctx.guild.id, { SendMessages: false }, { reason: `Lockall par ${ctx.author.tag}` }).then(() => true).catch(() => false)) done++;
      }
      return ctx.ok('Serveur verrouillé', `${done}/${channels.size} salon(s) verrouillé(s).`);
    }
  },
  {
    name: 'unlockall', description: 'Déverrouiller tous les salons textuels du serveur', category: 'moderation', perms: [P.ManageChannels], mod: true,
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const channels = ctx.guild.channels.cache.filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement);
      let done = 0;
      for (const ch of channels.values()) {
        if (await ch.permissionOverwrites.edit(ctx.guild.id, { SendMessages: null }, { reason: `Unlockall par ${ctx.author.tag}` }).then(() => true).catch(() => false)) done++;
      }
      return ctx.ok('Serveur déverrouillé', `${done}/${channels.size} salon(s) déverrouillé(s).`);
    }
  },
  {
    name: 'hide', description: 'Cacher un salon pour @everyone', category: 'moderation', perms: [P.ManageChannels], mod: true, usage: '[#salon]',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const ch = ctx.args[0] ? resolveChannel(ctx.guild, ctx.args[0]) : ctx.channel;
      if (!ch) return ctx.fail('Salon introuvable.');
      await ch.permissionOverwrites.edit(ctx.guild.id, { ViewChannel: false }, { reason: `Salon caché par ${ctx.author.tag}` });
      return ctx.ok('Salon caché', `<#${ch.id}> est maintenant invisible pour @everyone.`);
    }
  },
  {
    name: 'unhide', description: 'Rendre un salon visible pour @everyone', category: 'moderation', perms: [P.ManageChannels], mod: true, usage: '[#salon]',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const ch = ctx.args[0] ? resolveChannel(ctx.guild, ctx.args[0]) : ctx.channel;
      if (!ch) return ctx.fail('Salon introuvable.');
      await ch.permissionOverwrites.edit(ctx.guild.id, { ViewChannel: null }, { reason: `Salon rendu visible par ${ctx.author.tag}` });
      return ctx.ok('Salon rendu visible', `<#${ch.id}> est de nouveau visible pour @everyone.`);
    }
  },
  {
    name: 'hideall', description: 'Cacher tous les salons du serveur pour @everyone', category: 'moderation', perms: [P.ManageChannels], mod: true,
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const channels = ctx.guild.channels.cache.filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === ChannelType.GuildVoice);
      let done = 0;
      for (const ch of channels.values()) {
        if (await ch.permissionOverwrites.edit(ctx.guild.id, { ViewChannel: false }, { reason: `Hideall par ${ctx.author.tag}` }).then(() => true).catch(() => false)) done++;
      }
      return ctx.ok('Salons cachés', `${done}/${channels.size} salon(s) caché(s) pour @everyone.`);
    }
  },
  {
    name: 'unhideall', description: 'Rendre tous les salons visibles pour @everyone', category: 'moderation', perms: [P.ManageChannels], mod: true,
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const channels = ctx.guild.channels.cache.filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === ChannelType.GuildVoice);
      let done = 0;
      for (const ch of channels.values()) {
        if (await ch.permissionOverwrites.edit(ctx.guild.id, { ViewChannel: null }, { reason: `Unhideall par ${ctx.author.tag}` }).then(() => true).catch(() => false)) done++;
      }
      return ctx.ok('Salons visibles', `${done}/${channels.size} salon(s) rendu(s) visible(s).`);
    }
  },
  {
    name: 'nuke', description: 'Recréer entièrement un salon (supprime et clone)', category: 'moderation', perms: [P.ManageChannels], mod: true, usage: '<confirmer> [#salon]',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      const confirmIndex = ctx.args.findIndex(a => a.toLowerCase() === 'confirmer');
      if (confirmIndex === -1) return ctx.fail(`Cette action supprime le salon. Utilise \`${ctx.prefix}nuke confirmer [#salon]\` pour confirmer.`);
      const chArg = ctx.args.find((a, i) => i !== confirmIndex);
      const ch = chArg ? resolveChannel(ctx.guild, chArg, [ChannelType.GuildText, ChannelType.GuildAnnouncement]) : ctx.channel;
      if (!ch || typeof ch.clone !== 'function') return ctx.fail('Ce salon ne peut pas être recréé.');
      const created = await ch.clone({ reason: `Nuke par ${ctx.author.tag}` });
      await ch.delete(`Nuke par ${ctx.author.tag}`).catch(() => {});
      await logAction(ctx, 'Nuke', `<#${created.id}> (\`${created.name}\`)`, null, `Salon recréé par ${ctx.author.tag}`);
      if (ch.id !== ctx.channel.id) return ctx.ok('Salon recréé', `Le salon a été recréé : <#${created.id}>.`);
      await created.send(payload({ title: 'Salon recréé', body: `Le salon a été recréé par <@${ctx.author.id}>.`, color: COLORS.green })).catch(() => {});
    }
  },
  {
    name: 'addrole', description: 'Ajouter un rôle à un membre', category: 'moderation', perms: [P.ManageRoles], mod: true, usage: '<@membre> <@role> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.ManageRoles)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      const role = resolveRole(ctx.guild, ctx.args[1]);
      if (!role || role.id === ctx.guild.id || role.managed || !role.editable) return ctx.fail('Rôle invalide ou au-dessus de mon rôle le plus haut.');
      if (member.roles.cache.has(role.id)) return ctx.fail('Ce membre possède déjà ce rôle.');
      const reason = ctx.args.slice(2).join(' ').slice(0, 500) || `Ajout du rôle ${role.name}`;
      await member.roles.add(role, reason);
      await logAction(ctx, 'Addrole', `<@${member.id}> + <@&${role.id}>`, member.id, reason);
      return ctx.ok('Rôle ajouté', `**Membre :** <@${member.id}>\n**Rôle :** <@&${role.id}>`);
    }
  },
  {
    name: 'removerole', description: 'Retirer un rôle à un membre', category: 'moderation', perms: [P.ManageRoles], mod: true, usage: '<@membre> <@role> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.ManageRoles)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      const role = resolveRole(ctx.guild, ctx.args[1]);
      if (!role || role.id === ctx.guild.id || role.managed || !role.editable) return ctx.fail('Rôle invalide ou au-dessus de mon rôle le plus haut.');
      if (!member.roles.cache.has(role.id)) return ctx.fail('Ce membre ne possède pas ce rôle.');
      const reason = ctx.args.slice(2).join(' ').slice(0, 500) || `Retrait du rôle ${role.name}`;
      await member.roles.remove(role, reason);
      await logAction(ctx, 'Removerole', `<@${member.id}> - <@&${role.id}>`, member.id, reason);
      return ctx.ok('Rôle retiré', `**Membre :** <@${member.id}>\n**Rôle :** <@&${role.id}>`);
    }
  },
  {
    name: 'inrole', description: 'Lister les membres qui possèdent un rôle', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@role>',
    execute: ctx => {
      if (!can(ctx)) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role) return ctx.fail('Utilisation : `+inrole <@role>`');
      const members = role.members;
      const lines = members.first(50).map(m => `- <@${m.id}> (\`${m.user.tag}\`)`);
      return ctx.note(`Membres avec ${role.name} (${members.size})`, lines.join('\n') || '*Aucun membre en cache ne possède ce rôle.*');
    }
  },
  {
    name: 'roleaddall', description: 'Ajouter un rôle à tous les membres du serveur', category: 'moderation', perms: [P.ManageRoles], mod: true, usage: '<@role>',
    execute: async ctx => {
      if (!can(ctx, P.ManageRoles)) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role || role.id === ctx.guild.id || role.managed || !role.editable) return ctx.fail('Rôle invalide ou au-dessus de mon rôle le plus haut.');
      const members = await ctx.guild.members.fetch();
      const targets = [...members.values()].filter(m => !m.user.bot && !m.roles.cache.has(role.id));
      let done = 0;
      for (let i = 0; i < targets.length; i += 8) {
        const res = await Promise.all(targets.slice(i, i + 8).map(m => m.roles.add(role, `Roleaddall par ${ctx.author.tag}`).then(() => true).catch(() => false)));
        done += res.filter(Boolean).length;
      }
      await logAction(ctx, 'Roleaddall', `<@&${role.id}> → ${done} membre(s)`, null, `Par ${ctx.author.tag}`);
      return ctx.ok('Rôle ajouté à tous', `<@&${role.id}> ajouté à **${done}** membre(s) (${targets.length - done} échec(s)).`);
    }
  },
  {
    name: 'roleremoveall', description: 'Retirer un rôle à tous les membres du serveur', category: 'moderation', perms: [P.ManageRoles], mod: true, usage: '<@role>',
    execute: async ctx => {
      if (!can(ctx, P.ManageRoles)) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role || role.id === ctx.guild.id || role.managed || !role.editable) return ctx.fail('Rôle invalide ou au-dessus de mon rôle le plus haut.');
      const members = await ctx.guild.members.fetch();
      const targets = [...members.values()].filter(m => m.roles.cache.has(role.id));
      let done = 0;
      for (let i = 0; i < targets.length; i += 8) {
        const res = await Promise.all(targets.slice(i, i + 8).map(m => m.roles.remove(role, `Roleremoveall par ${ctx.author.tag}`).then(() => true).catch(() => false)));
        done += res.filter(Boolean).length;
      }
      await logAction(ctx, 'Roleremoveall', `<@&${role.id}> → ${done} membre(s)`, null, `Par ${ctx.author.tag}`);
      return ctx.ok('Rôle retiré à tous', `<@&${role.id}> retiré à **${done}** membre(s) (${targets.length - done} échec(s)).`);
    }
  },
  {
    name: 'voicekick', description: 'Déconnecter un membre d\'un salon vocal', category: 'moderation', perms: [P.MoveMembers], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.MoveMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.voice?.channel) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      const channelId = member.voice.channelId;
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Voice kick';
      await member.voice.disconnect(reason);
      await logAction(ctx, 'Voicekick', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Membre déconnecté', `<@${member.id}> a été déconnecté de <#${channelId}>.`);
    }
  },
  {
    name: 'voicemove', description: 'Déplacer un membre dans un autre salon vocal', category: 'moderation', perms: [P.MoveMembers], mod: true, usage: '<@membre> <#vocal> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.MoveMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      const ch = resolveChannel(ctx.guild, ctx.args[1], [ChannelType.GuildVoice, ChannelType.GuildStageVoice]);
      if (!member.voice?.channel) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      if (!ch) return ctx.fail('Salon vocal de destination introuvable.');
      const reason = ctx.args.slice(2).join(' ').slice(0, 500) || 'Voice move';
      await member.voice.setChannel(ch, reason);
      await logAction(ctx, 'Voicemove', `<@${member.id}> → <#${ch.id}>`, member.id, reason);
      return ctx.ok('Membre déplacé', `<@${member.id}> a été déplacé dans <#${ch.id}>.`);
    }
  },
  {
    name: 'voicemute', description: 'Rendre un membre muet dans un salon vocal', category: 'moderation', perms: [P.MuteMembers], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.MuteMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.voice?.channel) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Voice mute';
      await member.voice.setMute(true, reason);
      await logAction(ctx, 'Voicemute', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Membre rendu muet', `<@${member.id}> est maintenant muet dans <#${member.voice.channelId}>.`);
    }
  },
  {
    name: 'voiceunmute', description: 'Rétablir le micro d\'un membre en vocal', category: 'moderation', perms: [P.MuteMembers], mod: true, usage: '<@membre>',
    execute: async ctx => {
      if (!can(ctx, P.MuteMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.voice?.channel) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      await member.voice.setMute(false, `Voice unmute par ${ctx.author.tag}`);
      await logAction(ctx, 'Voiceunmute', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, 'Voice unmute');
      return ctx.ok('Micro rétabli', `<@${member.id}> n'est plus muet.`);
    }
  },
  {
    name: 'deafen', description: 'Rendre un membre sourd dans un salon vocal', category: 'moderation', perms: [P.DeafenMembers], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.DeafenMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.voice?.channel) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Deafen';
      await member.voice.setDeaf(true, reason);
      await logAction(ctx, 'Deafen', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, reason);
      return ctx.ok('Membre rendu sourd', `<@${member.id}> est maintenant sourd dans <#${member.voice.channelId}>.`);
    }
  },
  {
    name: 'undeafen', description: 'Rendre l\'audio à un membre sourd', category: 'moderation', perms: [P.DeafenMembers], mod: true, usage: '<@membre>',
    execute: async ctx => {
      if (!can(ctx, P.DeafenMembers)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      if (!member.voice?.channel) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      await member.voice.setDeaf(false, `Undeafen par ${ctx.author.tag}`);
      await logAction(ctx, 'Undeafen', `<@${member.id}> (\`${member.user.tag}\`)`, member.id, 'Undeafen');
      return ctx.ok('Audio rétabli', `<@${member.id}> n'est plus sourd.`);
    }
  },
  {
    name: 'moveall', description: 'Déplacer tous les membres d\'un salon vocal vers un autre', category: 'moderation', perms: [P.MoveMembers], mod: true, usage: '<#vocal_destination> [#vocal_source]',
    execute: async ctx => {
      if (!can(ctx, P.MoveMembers)) return deny(ctx);
      const dest = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildVoice, ChannelType.GuildStageVoice]);
      if (!dest) return ctx.fail(`Utilisation : \`${ctx.prefix}moveall #vocal_destination [#vocal_source]\``);
      const source = ctx.args[1] ? resolveChannel(ctx.guild, ctx.args[1], [ChannelType.GuildVoice, ChannelType.GuildStageVoice]) : ctx.member.voice?.channel;
      if (!source) return ctx.fail("Indique le salon source ou rejoins un salon vocal.");
      if (source.id === dest.id) return ctx.fail('Le salon source et le salon de destination sont identiques.');
      const targets = [...source.members.values()].filter(m => !m.user.bot && m.voice.channelId === source.id);
      let done = 0;
      for (const m of targets) {
        if (await m.voice.setChannel(dest, `Moveall par ${ctx.author.tag}`).then(() => true).catch(() => false)) done++;
      }
      return ctx.ok('Membres déplacés', `${done}/${targets.length} membre(s) déplacé(s) de <#${source.id}> vers <#${dest.id}>.`);
    }
  },
  {
    name: 'voicekickall', description: 'Déconnecter tous les membres d\'un salon vocal', category: 'moderation', perms: [P.MoveMembers], mod: true, usage: '[#vocal]',
    execute: async ctx => {
      if (!can(ctx, P.MoveMembers)) return deny(ctx);
      const source = ctx.args[0] ? resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildVoice, ChannelType.GuildStageVoice]) : ctx.member.voice?.channel;
      if (!source) return ctx.fail("Indique le salon vocal ou rejoins-le.");
      const targets = [...source.members.values()].filter(m => !m.user.bot && m.voice.channelId === source.id);
      let done = 0;
      for (const m of targets) {
        if (await m.voice.disconnect(`Voicekickall par ${ctx.author.tag}`).then(() => true).catch(() => false)) done++;
      }
      await logAction(ctx, 'Voicekickall', `<#${source.id}> → ${done} membre(s)`, null, `Par ${ctx.author.tag}`);
      return ctx.ok('Salon vocal vidé', `${done}/${targets.length} membre(s) déconnecté(s) de <#${source.id}>.`);
    }
  },
  {
    name: 'nick', description: 'Changer le pseudo d\'un membre', category: 'moderation', perms: [P.ManageNicknames], mod: true, usage: '<@membre> <pseudo> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.ManageNicknames)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      const pseudo = ctx.args[1];
      if (!pseudo) return ctx.fail('Utilisation : `+nick <@membre> <pseudo> [raison]`');
      const reason = ctx.args.slice(2).join(' ').slice(0, 500) || 'Changement de pseudo';
      await member.setNickname(pseudo.slice(0, 32), reason);
      await logAction(ctx, 'Nick', `<@${member.id}> → \`${pseudo}\``, member.id, reason);
      return ctx.ok('Pseudo modifié', `**Membre :** <@${member.id}>\n**Nouveau pseudo :** ${pseudo}`);
    }
  },
  {
    name: 'resetnick', description: 'Réinitialiser le pseudo d\'un membre', category: 'moderation', perms: [P.ManageNicknames], mod: true, usage: '<@membre> [raison]',
    execute: async ctx => {
      if (!can(ctx, P.ManageNicknames)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0]);
      const reason = ctx.args.slice(1).join(' ').slice(0, 500) || 'Réinitialisation du pseudo';
      await member.setNickname(null, reason);
      await logAction(ctx, 'Resetnick', `<@${member.id}>`, member.id, reason);
      return ctx.ok('Pseudo réinitialisé', `<@${member.id}> a retrouvé son pseudo d'origine.`);
    }
  },
  {
    name: 'snipe', description: 'Afficher les derniers messages supprimés du salon', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '[nombre]',
    execute: ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const list = snipe.getDeleted(ctx.channel.id).slice(0, Math.min(Math.max(parseInt(ctx.args[0], 10) || 5, 1), 10));
      if (!list.length) return ctx.note('Snipe', '*Aucun message supprimé récemment dans ce salon.*');
      return ctx.note(`Messages supprimés (${list.length})`, list.map(m => `**${m.authorTag}** · <t:${Math.floor(m.at / 1000)}:R>\n${m.content ? m.content.slice(0, 500) : '*Aucun texte*'}${m.attachments.length ? `\n**Pièces jointes :** ${m.attachments.length}` : ''}`).join('\n\n').slice(0, 3900));
    }
  },
  {
    name: 'editsnipe', description: 'Afficher les derniers messages modifiés du salon', category: 'moderation', perms: [P.ManageMessages], mod: true, usage: '[nombre]',
    execute: ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const list = snipe.getEdited(ctx.channel.id).slice(0, Math.min(Math.max(parseInt(ctx.args[0], 10) || 5, 1), 10));
      if (!list.length) return ctx.note('Edit snipe', '*Aucun message modifié récemment dans ce salon.*');
      return ctx.note(`Messages modifiés (${list.length})`, list.map(m => `**${m.authorTag}** · <t:${Math.floor(m.at / 1000)}:R>\n**Avant :** ${m.before ? m.before.slice(0, 300) : '*vide*'}\n**Après :** ${m.after ? m.after.slice(0, 300) : '*vide*'}`).join('\n\n').slice(0, 3900));
    }
  },
  {
    name: 'clearsnipe', description: 'Vider l\'historique snipe du salon', category: 'moderation', perms: [P.ManageMessages], mod: true,
    execute: ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      snipe.clear(ctx.channel.id);
      return ctx.ok('Snipe vidé', "L'historique des messages supprimés et modifiés de ce salon a été vidé.");
    }
  }
];
