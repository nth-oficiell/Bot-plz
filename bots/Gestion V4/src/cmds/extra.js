// Commandes pratiques ajoutées : infos serveur, salons, messages et modération de masse.
const { ChannelType, PermissionFlagsBits: P, SnowflakeUtil } = require('discord.js');
const {
  COLORS, store, parseId, parseHex, resolveRole, resolveChannel, UserError
} = require('../core');
const logs = require('../logs');
const salonsroles = require('../salonsroles');
const { V2, textBox } = require('../ui');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const DAY = 24 * 60 * 60 * 1000;

async function allMembers(guild) {
  if (guild.members.cache.size < guild.memberCount) await guild.members.fetch().catch(() => {});
  return [...guild.members.cache.values()];
}

function list(lines, max = 40) {
  const out = lines.slice(0, max);
  if (lines.length > max) out.push(`… et ${lines.length - max} autre(s).`);
  return out.join('\n').slice(0, 3900);
}

async function memberArg(ctx, arg) {
  if (!arg) return ctx.member;
  const id = parseId(arg);
  const m = id ? await ctx.guild.members.fetch(id).catch(() => null) : null;
  if (!m) throw new UserError("Ce membre n'est pas sur le serveur.");
  return m;
}

async function botMessage(ctx, id) {
  if (!/^\d{17,20}$/.test(String(id || ''))) throw new UserError('Donne l\'identifiant du message (clic droit sur le message, Copier l\'identifiant).');
  const msg = await ctx.channel.messages.fetch(id).catch(() => null);
  if (!msg) throw new UserError('Message introuvable dans ce salon.');
  return msg;
}

async function logMod(ctx, type, body) {
  await logs.record(ctx.guild, {
    type, userId: null, moderatorId: ctx.author.id, reason: '',
    title: `Modération : ${type}`, body: `${body}\n**Modérateur :** <@${ctx.author.id}>`, color: COLORS.yellow
  }).catch(() => {});
}

async function massRole(ctx, role, filter, label) {
  if (!role || role.id === ctx.guild.id || role.managed || !role.editable) return ctx.fail('Rôle invalide ou au-dessus de mon rôle le plus haut.');
  if (salonsroles.roleBlocked(ctx.guild.id, 'antiaddrole', role.id)) return ctx.fail(`**${role.name}** ne peut pas être ajouté via cette commande.`);
  const targets = (await allMembers(ctx.guild)).filter(m => filter(m) && !m.roles.cache.has(role.id));
  let done = 0;
  for (let i = 0; i < targets.length; i += 8) {
    const res = await Promise.all(targets.slice(i, i + 8).map(m => m.roles.add(role, `${label} par ${ctx.author.tag}`).then(() => true).catch(() => false)));
    done += res.filter(Boolean).length;
  }
  await logMod(ctx, label, `**Rôle :** <@&${role.id}>\n**Membres :** ${done}`);
  return ctx.ok('Rôle ajouté', `<@&${role.id}> ajouté à **${done}** membre(s)${targets.length - done ? ` (${targets.length - done} échec(s))` : ''}.`);
}

const notesOf = guildId => structuredClone(store.peek(guildId, 'modnotes') || {});

module.exports = [
  // ── Général ──────────────────────────────────────────────
  {
    name: 'permissions', description: 'Afficher les permissions d\'un membre (dans le salon ou sur le serveur)', category: 'general', usage: '[@membre] [#salon]',
    execute: async ctx => {
      const member = await memberArg(ctx, ctx.args.find(a => !/^<#/.test(a)));
      const chArg = ctx.args.find(a => /^<#\d+>$/.test(a));
      const ch = chArg ? resolveChannel(ctx.guild, chArg) : null;
      const perms = ch ? member.permissionsIn(ch) : member.permissions;
      if (perms.has(P.Administrator)) return ctx.note(`Permissions de ${member.displayName}`, `<@${member.id}> est **administrateur** : il a toutes les permissions${ch ? ` dans <#${ch.id}>` : ''}.`);
      const names = perms.toArray();
      return ctx.note(`Permissions de ${member.displayName}${ch ? ` dans #${ch.name}` : ''} (${names.length})`, names.length ? names.map(n => `\`${n}\``).join(', ') : 'Aucune permission.');
    }
  },
  {
    name: 'admins', description: 'Lister les membres et bots administrateurs du serveur', category: 'general',
    execute: async ctx => {
      const admins = (await allMembers(ctx.guild)).filter(m => m.permissions.has(P.Administrator));
      const humans = admins.filter(m => !m.user.bot).map(m => `- <@${m.id}>${m.id === ctx.guild.ownerId ? ' · propriétaire' : ''}`);
      const bots = admins.filter(m => m.user.bot).map(m => `- <@${m.id}> · bot`);
      return ctx.note(`Administrateurs (${admins.length})`, list([...humans, ...bots]) || 'Aucun administrateur.');
    }
  },
  {
    name: 'botlist', description: 'Lister les bots du serveur', category: 'general',
    execute: async ctx => {
      const bots = (await allMembers(ctx.guild)).filter(m => m.user.bot);
      if (!bots.length) return ctx.note('Bots', 'Aucun bot sur ce serveur.');
      return ctx.note(`Bots (${bots.length})`, list(bots.map(m => `- <@${m.id}> · ajouté ${ts(m.joinedTimestamp)}${m.permissions.has(P.Administrator) ? ' · **admin**' : ''}`)));
    }
  },
  {
    name: 'newmembers', description: 'Lister les derniers membres arrivés', category: 'general', usage: '[nombre 1-30]',
    execute: async ctx => {
      const n = Math.min(Math.max(parseInt(ctx.args[0], 10) || 10, 1), 30);
      const members = (await allMembers(ctx.guild)).filter(m => m.joinedTimestamp).sort((a, b) => b.joinedTimestamp - a.joinedTimestamp).slice(0, n);
      return ctx.note(`${members.length} derniers arrivés`, list(members.map(m => `- <@${m.id}> · arrivé ${ts(m.joinedTimestamp)} · compte créé ${ts(m.user.createdTimestamp)}`)) || 'Aucun membre.');
    }
  },
  {
    name: 'newaccounts', description: 'Lister les membres dont le compte Discord est récent (comptes suspects)', category: 'general', usage: '[jours 1-90]',
    execute: async ctx => {
      const days = Math.min(Math.max(parseInt(ctx.args[0], 10) || 7, 1), 90);
      const since = Date.now() - days * DAY;
      const found = (await allMembers(ctx.guild)).filter(m => !m.user.bot && m.user.createdTimestamp > since).sort((a, b) => b.user.createdTimestamp - a.user.createdTimestamp);
      if (!found.length) return ctx.note('Comptes récents', `Aucun membre n'a un compte de moins de ${days} jour(s).`);
      return ctx.note(`Comptes de moins de ${days} jour(s) (${found.length})`, list(found.map(m => `- <@${m.id}> · créé ${ts(m.user.createdTimestamp)}`)));
    }
  },
  {
    name: 'joinpos', description: 'Afficher la position d\'arrivée d\'un membre sur le serveur', category: 'general', usage: '[@membre]',
    execute: async ctx => {
      const member = await memberArg(ctx, ctx.args[0]);
      const sorted = (await allMembers(ctx.guild)).filter(m => m.joinedTimestamp).sort((a, b) => a.joinedTimestamp - b.joinedTimestamp);
      const pos = sorted.findIndex(m => m.id === member.id) + 1;
      return ctx.note('Position d\'arrivée', `<@${member.id}> est le **${pos === 1 ? '1ᵉʳ' : `${pos}ᵉ`}** membre arrivé sur ${ctx.guild.name} (sur ${sorted.length}), ${ts(member.joinedTimestamp)}.`);
    }
  },
  {
    name: 'snowflake', description: 'Afficher la date de création d\'un identifiant Discord', category: 'general', usage: '<id>',
    execute: ctx => {
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail('Donne un identifiant Discord (membre, salon, rôle, message…).');
      const ms = Number(SnowflakeUtil.timestampFrom(id));
      return ctx.note('Identifiant Discord', `**ID :** \`${id}\`\n**Créé le :** ${ts(ms, 'F')} (${ts(ms)})`);
    }
  },
  {
    name: 'color', description: 'Afficher une couleur hexadécimale', category: 'general', usage: '<#hex>',
    execute: ctx => {
      const hex = parseHex(ctx.args[0]);
      if (hex == null) return ctx.fail('Couleur invalide. Exemple : `#5865F2`.');
      const h = hex.toString(16).padStart(6, '0').toUpperCase();
      const [r, g, b] = [hex >> 16 & 255, hex >> 8 & 255, hex & 255];
      return ctx.send({ title: `Couleur #${h}`, body: `**Hex :** \`#${h}\`\n**RGB :** \`${r}, ${g}, ${b}\`\n**Décimal :** \`${hex}\``, color: hex });
    }
  },
  {
    name: 'serverbanner', description: 'Afficher la bannière du serveur', category: 'general',
    execute: ctx => {
      const url = ctx.guild.bannerURL({ size: 1024, extension: 'png' }) || ctx.guild.splashURL?.({ size: 1024, extension: 'png' });
      if (!url) return ctx.fail("Ce serveur n'a pas de bannière.");
      return ctx.send({ title: `Bannière de ${ctx.guild.name}`, body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  },
  {
    name: 'voicecount', description: 'Afficher combien de membres sont en vocal', category: 'general',
    execute: ctx => {
      const vcs = [...ctx.guild.channels.cache.values()].filter(c => c.isVoiceBased?.() && c.members?.size);
      const total = vcs.reduce((n, c) => n + c.members.size, 0);
      if (!total) return ctx.note('Vocal', 'Personne n\'est en vocal.');
      const lines = vcs.sort((a, b) => b.members.size - a.members.size).map(c => `- <#${c.id}> · **${c.members.size}**`);
      return ctx.note(`En vocal : ${total} membre(s)`, list(lines, 25));
    }
  },
  {
    name: 'serverinvites', description: 'Lister les invitations du serveur et leurs utilisations', category: 'general', perms: [P.ManageGuild],
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const invites = await ctx.guild.invites.fetch().catch(() => null);
      if (!invites) return ctx.fail('Je n\'ai pas la permission de voir les invitations.');
      if (!invites.size) return ctx.note('Invitations', 'Aucune invitation active.');
      const lines = [...invites.values()].sort((a, b) => (b.uses || 0) - (a.uses || 0))
        .map(i => `- \`${i.code}\` · ${i.inviter ? `<@${i.inviter.id}>` : 'inconnu'} · **${i.uses || 0}** utilisation(s)${i.expiresTimestamp ? ` · expire ${ts(i.expiresTimestamp)}` : ''}`);
      return ctx.note(`Invitations (${invites.size})`, list(lines, 30));
    }
  },
  {
    name: 'webhooks', description: 'Lister les webhooks du serveur (utile pour repérer un webhook suspect)', category: 'general', perms: [P.ManageWebhooks],
    execute: async ctx => {
      if (!ctx.can([P.ManageWebhooks])) return deny(ctx);
      const hooks = await ctx.guild.fetchWebhooks().catch(() => null);
      if (!hooks) return ctx.fail('Je n\'ai pas la permission de voir les webhooks.');
      if (!hooks.size) return ctx.note('Webhooks', 'Aucun webhook sur ce serveur.');
      return ctx.note(`Webhooks (${hooks.size})`, list([...hooks.values()].map(w => `- **${w.name}** · <#${w.channelId}> · créé par ${w.owner ? `<@${w.owner.id}>` : 'inconnu'}`), 30));
    }
  },
  {
    name: 'auditlog', description: 'Afficher les dernières actions du journal d\'audit', category: 'general', perms: [P.ViewAuditLog], usage: '[nombre 1-20]',
    execute: async ctx => {
      if (!ctx.can([P.ViewAuditLog])) return deny(ctx);
      const n = Math.min(Math.max(parseInt(ctx.args[0], 10) || 10, 1), 20);
      const logsRes = await ctx.guild.fetchAuditLogs({ limit: n }).catch(() => null);
      if (!logsRes) return ctx.fail('Je n\'ai pas la permission de voir le journal d\'audit.');
      const KIND = { Create: 'Création', Delete: 'Suppression', Update: 'Modification' };
      const lines = [...logsRes.entries.values()].map(e => `- **${KIND[e.actionType] || 'Action'}** · ${e.targetType || 'Inconnu'} · ${e.executor ? `<@${e.executor.id}>` : 'inconnu'} · ${ts(e.createdTimestamp)}`);
      return ctx.note(`Journal d'audit (${lines.length})`, list(lines, 20) || 'Aucune entrée.');
    }
  },

  // ── Salons ──────────────────────────────────────────────
  {
    name: 'topic', description: 'Changer le sujet du salon', category: 'salons', perms: [P.ManageChannels], usage: '<texte|off>',
    execute: async ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const text = ctx.args.join(' ').trim();
      if (!text) return ctx.fail(`Utilisation : \`${ctx.prefix}topic <texte>\` ou \`${ctx.prefix}topic off\``);
      if (typeof ctx.channel.setTopic !== 'function') return ctx.fail('Ce salon n\'a pas de sujet.');
      await ctx.channel.setTopic(text.toLowerCase() === 'off' ? null : text.slice(0, 1024), `Topic par ${ctx.author.tag}`);
      return ctx.ok('Sujet modifié', text.toLowerCase() === 'off' ? 'Le sujet du salon a été retiré.' : `Nouveau sujet : ${text.slice(0, 1024)}`);
    }
  },
  {
    name: 'renamechannel', description: 'Renommer un salon', category: 'salons', perms: [P.ManageChannels], usage: '[#salon] <nom>',
    execute: async ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const first = ctx.args[0] && /^<#\d+>$/.test(ctx.args[0]) ? resolveChannel(ctx.guild, ctx.args[0]) : null;
      const ch = first || ctx.channel;
      const name = ctx.args.slice(first ? 1 : 0).join(' ').trim().slice(0, 100);
      if (!name) return ctx.fail(`Utilisation : \`${ctx.prefix}renamechannel [#salon] <nom>\``);
      const old = ch.name;
      await ch.setName(name, `Renommé par ${ctx.author.tag}`);
      return ctx.ok('Salon renommé', `\`${old}\` → <#${ch.id}>`);
    }
  },
  {
    name: 'createchannel', description: 'Créer un salon textuel ou vocal', category: 'salons', perms: [P.ManageChannels], usage: '<nom> [texte|vocal]',
    execute: async ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const args = ctx.args.slice();
      const last = String(args[args.length - 1] || '').toLowerCase();
      const voice = ['vocal', 'voc', 'voice'].includes(last);
      if (voice || ['texte', 'text'].includes(last)) args.pop();
      const name = args.join(' ').trim().slice(0, 100);
      if (!name) return ctx.fail(`Utilisation : \`${ctx.prefix}createchannel <nom> [texte|vocal]\``);
      const ch = await ctx.guild.channels.create({ name, type: voice ? ChannelType.GuildVoice : ChannelType.GuildText, parent: ctx.channel.parentId || undefined, reason: `Créé par ${ctx.author.tag}` });
      return ctx.ok('Salon créé', `${voice ? 'Salon vocal' : 'Salon'} <#${ch.id}> créé.`);
    }
  },
  {
    name: 'deletechannel', description: 'Supprimer un salon (demande une confirmation)', category: 'salons', perms: [P.ManageChannels], usage: '<#salon> confirmer',
    execute: async ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const ch = resolveChannel(ctx.guild, ctx.args[0]);
      if (!ch) return ctx.fail(`Utilisation : \`${ctx.prefix}deletechannel <#salon> confirmer\``);
      if (String(ctx.args[1] || '').toLowerCase() !== 'confirmer') return ctx.fail(`Cette action supprime <#${ch.id}> pour de bon. Tape \`${ctx.prefix}deletechannel <#${ch.id}> confirmer\`.`);
      const name = ch.name;
      await ch.delete(`Supprimé par ${ctx.author.tag}`);
      if (ch.id === ctx.channel.id) return;
      return ctx.ok('Salon supprimé', `Le salon \`${name}\` a été supprimé.`);
    }
  },
  {
    name: 'clonechannel', description: 'Dupliquer un salon avec ses permissions (sans les messages)', category: 'salons', perms: [P.ManageChannels], usage: '[#salon] [nouveau nom]',
    execute: async ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const first = ctx.args[0] && /^<#\d+>$/.test(ctx.args[0]) ? resolveChannel(ctx.guild, ctx.args[0]) : null;
      const ch = first || ctx.channel;
      if (typeof ch.clone !== 'function') return ctx.fail('Ce salon ne peut pas être dupliqué.');
      const name = ctx.args.slice(first ? 1 : 0).join(' ').trim().slice(0, 100) || ch.name;
      const copy = await ch.clone({ name, reason: `Cloné par ${ctx.author.tag}` });
      return ctx.ok('Salon dupliqué', `<#${copy.id}> est une copie de <#${ch.id}>.`);
    }
  },

  // ── Messages ─────────────────────────────────────────────
  {
    name: 'editmsg', description: 'Modifier un message envoyé par le bot dans ce salon', category: 'messages', perms: [P.ManageMessages], usage: '<id_message> <nouveau texte>',
    execute: async ctx => {
      if (!ctx.can([P.ManageMessages])) return deny(ctx);
      const msg = await botMessage(ctx, ctx.args[0]);
      if (msg.author.id !== ctx.client.user.id) return ctx.fail('Je ne peux modifier que mes propres messages.');
      const text = ctx.args.slice(1).join(' ').trim();
      if (!text) return ctx.fail(`Utilisation : \`${ctx.prefix}editmsg <id_message> <nouveau texte>\``);
      if (msg.flags?.has?.(V2)) {
        // Texte seul dans un container (commande say) : on change le texte et on garde le reste.
        const box = msg.components.length === 1 ? msg.components[0].toJSON() : null;
        if (box?.type !== 17 || box.components.length !== 1 || box.components[0].type !== 10) return ctx.fail('Ce message est un container : refais-le avec la commande embed.');
        box.components[0].content = text.slice(0, 2000);
        await msg.edit({ components: [box], flags: V2, allowedMentions: { parse: [] } });
      } else if (msg.embeds.length || msg.components.length || msg.attachments.size) {
        await msg.edit({ content: text.slice(0, 2000), allowedMentions: { parse: [] } });
      } else {
        await msg.edit({ content: null, embeds: [], ...textBox(text.slice(0, 2000)) });
      }
      return ctx.ok('Message modifié', `[Voir le message](${msg.url})`);
    }
  },
  {
    name: 'react', description: 'Ajouter une réaction du bot à un message', category: 'messages', perms: [P.ManageMessages], usage: '<id_message> <émoji>',
    execute: async ctx => {
      if (!ctx.can([P.ManageMessages])) return deny(ctx);
      const msg = await botMessage(ctx, ctx.args[0]);
      const emoji = ctx.args[1];
      if (!emoji) return ctx.fail(`Utilisation : \`${ctx.prefix}react <id_message> <émoji>\``);
      const ok = await msg.react(emoji).then(() => true).catch(() => false);
      if (!ok) return ctx.fail('Émoji invalide ou inaccessible pour le bot.');
      await ctx.message.delete().catch(() => {});
    }
  },
  {
    name: 'pin', description: 'Épingler un message du salon', category: 'messages', perms: [P.ManageMessages], usage: '<id_message>',
    execute: async ctx => {
      if (!ctx.can([P.ManageMessages])) return deny(ctx);
      const msg = await botMessage(ctx, ctx.args[0] || ctx.message.reference?.messageId);
      await msg.pin(`Épinglé par ${ctx.author.tag}`);
      return ctx.ok('Message épinglé', `[Voir le message](${msg.url})`);
    }
  },
  {
    name: 'unpin', description: 'Désépingler un message du salon', category: 'messages', perms: [P.ManageMessages], usage: '<id_message>',
    execute: async ctx => {
      if (!ctx.can([P.ManageMessages])) return deny(ctx);
      const msg = await botMessage(ctx, ctx.args[0] || ctx.message.reference?.messageId);
      if (!msg.pinned) return ctx.fail('Ce message n\'est pas épinglé.');
      await msg.unpin(`Désépinglé par ${ctx.author.tag}`);
      return ctx.ok('Message désépinglé', `[Voir le message](${msg.url})`);
    }
  },

  // ── Modération ───────────────────────────────────────────
  {
    name: 'massban', description: 'Bannir plusieurs utilisateurs par leurs identifiants (raid)', category: 'moderation', perms: [P.BanMembers], mod: true, usage: '<id1> <id2> ... [| raison]',
    execute: async ctx => {
      if (!ctx.can([P.BanMembers], { mod: true })) return deny(ctx);
      const raw = ctx.args.join(' ');
      const [idsPart, ...reasonParts] = raw.split('|');
      const reason = (reasonParts.join('|').trim() || 'Massban').slice(0, 400);
      const ids = [...new Set((idsPart.match(/\d{17,20}/g) || []))].slice(0, 50);
      if (!ids.length) return ctx.fail(`Utilisation : \`${ctx.prefix}massban <id1> <id2> ... | raison\` (50 au maximum)`);
      const me = ctx.guild.members.me;
      const isOwner = ctx.author.id === ctx.guild.ownerId;
      let done = 0; const skipped = [];
      for (const id of ids) {
        if ([ctx.author.id, ctx.client.user.id, ctx.guild.ownerId].includes(id)) { skipped.push(id); continue; }
        const m = ctx.guild.members.cache.get(id) || await ctx.guild.members.fetch(id).catch(() => null);
        if (m && (!m.bannable || (me && m.roles.highest.position >= me.roles.highest.position) || (!isOwner && m.roles.highest.position >= ctx.member.roles.highest.position))) { skipped.push(id); continue; }
        if (m && m.roles.cache.some(r => salonsroles.roleBlocked(ctx.guild.id, 'antibanrole', r.id))) { skipped.push(id); continue; }
        const ok = await ctx.guild.bans.create(id, { reason: `${reason} · par ${ctx.author.tag}` }).then(() => true).catch(() => false);
        if (ok) done++; else skipped.push(id);
      }
      await logMod(ctx, 'Massban', `**Bannis :** ${done}\n**Raison :** ${reason}`);
      return ctx.ok('Massban terminé', `**${done}** utilisateur(s) banni(s).${skipped.length ? `\nIgnorés (protégés, trop haut ou introuvables) : ${skipped.map(i => `\`${i}\``).join(', ')}` : ''}`);
    }
  },
  {
    name: 'dehoist', description: 'Retirer les caractères spéciaux en début de pseudo (!, ., etc.) pour éviter les membres en haut de liste', category: 'moderation', perms: [P.ManageNicknames], mod: true,
    execute: async ctx => {
      if (!ctx.can([P.ManageNicknames], { mod: true })) return deny(ctx);
      const hoisted = (await allMembers(ctx.guild)).filter(m => !m.user.bot && /^[^\p{L}\p{N}]/u.test(m.displayName) && m.manageable);
      if (!hoisted.length) return ctx.note('Dehoist', 'Aucun pseudo à corriger.');
      let done = 0;
      for (const m of hoisted.slice(0, 100)) {
        const clean = m.displayName.replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 32) || 'pseudo';
        if (await m.setNickname(clean, `Dehoist par ${ctx.author.tag}`).then(() => true).catch(() => false)) done++;
      }
      return ctx.ok('Dehoist terminé', `**${done}** pseudo(s) corrigé(s)${hoisted.length > 100 ? ` (relance pour les ${hoisted.length - 100} suivants)` : ''}.`);
    }
  },
  {
    name: 'rolehumans', description: 'Ajouter un rôle à tous les membres humains (sans les bots)', category: 'moderation', perms: [P.ManageRoles], mod: true, usage: '<@role>',
    execute: ctx => ctx.can([P.ManageRoles], { mod: true }) ? massRole(ctx, resolveRole(ctx.guild, ctx.args[0]), m => !m.user.bot, 'Rolehumans') : deny(ctx)
  },
  {
    name: 'rolebots', description: 'Ajouter un rôle à tous les bots du serveur', category: 'moderation', perms: [P.ManageRoles], mod: true, usage: '<@role>',
    execute: ctx => ctx.can([P.ManageRoles], { mod: true }) ? massRole(ctx, resolveRole(ctx.guild, ctx.args[0]), m => m.user.bot, 'Rolebots') : deny(ctx)
  },
  {
    name: 'modnote', description: 'Ajouter une note privée de modération sur un membre', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@membre|id> <note>',
    execute: async ctx => {
      if (!ctx.can([P.ModerateMembers], { mod: true })) return deny(ctx);
      const id = parseId(ctx.args[0]);
      const text = ctx.args.slice(1).join(' ').trim().slice(0, 300);
      if (!id || !text) return ctx.fail(`Utilisation : \`${ctx.prefix}modnote <@membre> <note>\``);
      const all = notesOf(ctx.guild.id);
      const mine = (all[id] ||= []);
      if (mine.length >= 25) return ctx.fail('Ce membre a déjà 25 notes. Supprime-en avec `modnotes @membre clear`.');
      mine.push({ by: ctx.author.id, at: Date.now(), text });
      store.set(ctx.guild.id, 'modnotes', all);
      await ctx.message.delete().catch(() => {});
      return ctx.ok('Note ajoutée', `Note n°${mine.length} ajoutée sur <@${id}>.`);
    }
  },
  {
    name: 'modnotes', description: 'Voir ou effacer les notes de modération d\'un membre', category: 'moderation', perms: [P.ModerateMembers], mod: true, usage: '<@membre|id> [clear]',
    execute: ctx => {
      if (!ctx.can([P.ModerateMembers], { mod: true })) return deny(ctx);
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail(`Utilisation : \`${ctx.prefix}modnotes <@membre> [clear]\``);
      const all = notesOf(ctx.guild.id);
      if (String(ctx.args[1] || '').toLowerCase() === 'clear') {
        delete all[id];
        store.set(ctx.guild.id, 'modnotes', all);
        return ctx.ok('Notes effacées', `Les notes de <@${id}> ont été supprimées.`);
      }
      const notes = all[id] || [];
      if (!notes.length) return ctx.note('Notes de modération', `Aucune note sur <@${id}>.`);
      return ctx.note(`Notes sur ${ctx.guild.members.cache.get(id)?.displayName || id} (${notes.length})`, list(notes.map((n, i) => `**${i + 1}.** ${n.text}\n-# par <@${n.by}> ${ts(n.at)}`), 25));
    }
  }
];
