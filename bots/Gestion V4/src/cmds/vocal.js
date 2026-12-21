const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const { parseId, resolveRole, resolveChannel, UserError, onOff } = require('../core');
const logs = require('../logs');
const voice = require('../voice');
const permissions = require('../permissions');
const tempvoice = require('../tempvoice');

const VOICE_TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
const allowed = (ctx, perm) => ctx.can([perm], { mod: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const voiceChannels = guild => [...guild.channels.cache.values()].filter(c => VOICE_TYPES.includes(c.type));
const myChannel = ctx => ctx.member?.voice?.channel || null;

async function memberOf(ctx, arg) {
  const id = parseId(arg);
  if (!id) throw new UserError('Membre introuvable. Utilise une mention ou un identifiant.');
  const member = ctx.guild.members.cache.get(id) || await ctx.guild.members.fetch(id).catch(() => null);
  if (!member) throw new UserError("Ce membre n'est pas sur le serveur.");
  return member;
}

function voiceArg(ctx, arg) {
  if (!arg) return null;
  const ch = resolveChannel(ctx.guild, arg, VOICE_TYPES);
  return ch || null;
}

async function moveAll(members, dest, reason) {
  let n = 0;
  for (const m of members) {
    if (m.voice.channelId === dest.id) continue;
    await m.voice.setChannel(dest, reason).then(() => n++).catch(() => {});
  }
  return n;
}

const ACTIONS = ['add', 'remove', 'clear', 'list'];
const readAction = raw => {
  const a = String(raw || 'list').toLowerCase();
  if (['add', 'ajouter'].includes(a)) return 'add';
  if (['remove', 'retirer', 'del'].includes(a)) return 'remove';
  if (['clear', 'vider'].includes(a)) return 'clear';
  return 'list';
};
const listBody = (items, empty) => `${items.length ? items.join('\n') : empty}\n\n**Total :** ${items.length}`;

async function voiceState(ctx, name, apply, done, perm) {
  if (!allowed(ctx, perm)) return deny(ctx);
  const member = await memberOf(ctx, ctx.args[0]);
  if (!member.voice?.channelId) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
  const reason = ctx.args.slice(1).join(' ').slice(0, 400) || 'Aucune raison';
  await apply(member, `${ctx.author.tag} : ${reason}`);
  await logs.record(ctx.guild, { type: name, userId: member.id, moderatorId: ctx.author.id, reason });
  return ctx.ok('Vocal', `${member} ${done}.`);
}

module.exports = [
  {
    name: 'unvoicemute', description: 'Unmute un membre en vocal', category: 'vocal', usage: '<@membre> [raison]',
    execute: ctx => voiceState(ctx, 'unvoicemute', (m, r) => m.voice.setMute(false, r), 'a été unmute en vocal', P.MuteMembers)
  },
  {
    name: 'voicedeaf', description: 'Mute casque un membre en vocal', category: 'vocal', usage: '<@membre> [raison]',
    execute: ctx => voiceState(ctx, 'voicedeaf', (m, r) => m.voice.setDeaf(true, r), 'a été mis en sourdine casque', P.DeafenMembers)
  },
  {
    name: 'unvoicedeaf', description: 'Unmute casque un membre en vocal', category: 'vocal', usage: '<@membre> [raison]',
    execute: ctx => voiceState(ctx, 'unvoicedeaf', (m, r) => m.voice.setDeaf(false, r), "n'est plus en sourdine casque", P.DeafenMembers)
  },
  {
    name: 'bring', description: "Déplacer tous les membres d'un salon vocal (ou de tous) vers un autre salon", category: 'vocal', usage: '[all] [salon source] [salon destination]',
    execute: async ctx => {
      if (!allowed(ctx, P.MoveMembers)) return deny(ctx);
      const first = String(ctx.args[0] || '').toLowerCase();
      const isAll = ['all', 'tous', 'serveur'].includes(first);
      const rest = isAll ? ctx.args.slice(1) : ctx.args;
      let sources;
      let dest;
      if (isAll) {
        dest = voiceArg(ctx, rest[0]) || myChannel(ctx);
        if (!dest) return ctx.fail(`Utilisation : \`${ctx.prefix}bring all [salon destination]\` ou rejoins un salon vocal.`);
        sources = voiceChannels(ctx.guild).filter(c => c.id !== dest.id);
      } else {
        const src = voiceArg(ctx, rest[0]) || myChannel(ctx);
        if (!src) return ctx.fail(`Utilisation : \`${ctx.prefix}bring <salon source> <salon destination>\` ou rejoins un salon vocal.`);
        dest = voiceArg(ctx, rest[1]) || (rest[0] ? myChannel(ctx) : null);
        sources = [src];
      }
      if (!dest) return ctx.fail('Indique un salon de destination ou rejoins un salon vocal.');
      const members = sources.flatMap(c => [...c.members.values()]);
      if (!members.length) return ctx.fail('Aucun membre à déplacer.');
      const n = await moveAll(members, dest, `Bring par ${ctx.author.tag}`);
      return ctx.ok('Vocal', `**${n}** membre(s) déplacé(s) vers <#${dest.id}>.`);
    }
  },
  {
    name: 'bringcc', description: "Déplacer aléatoirement les membres d'un salon vers les vocaux d'une catégorie", category: 'vocal', usage: '<#catégorie|#vocal> [salon source]',
    execute: async ctx => {
      if (!allowed(ctx, P.MoveMembers)) return deny(ctx);
      const targetArg = ctx.args[0];
      if (!targetArg) return ctx.fail(`Utilisation : \`${ctx.prefix}bringcc <#catégorie|#vocal> [salon source]\``);
      const target = resolveChannel(ctx.guild, targetArg, [ChannelType.GuildCategory, ...VOICE_TYPES]);
      if (!target) return ctx.fail('Catégorie ou salon vocal introuvable.');
      const categoryId = target.type === ChannelType.GuildCategory ? target.id : target.parentId;
      if (!categoryId) return ctx.fail("Ce salon n'est dans aucune catégorie.");
      const source = voiceArg(ctx, ctx.args[1]) || myChannel(ctx);
      if (!source) return ctx.fail(`Indique le salon vocal source : \`${ctx.prefix}bringcc <cible> <salon source>\`.`);
      const dests = voiceChannels(ctx.guild).filter(c => c.parentId === categoryId && c.id !== source.id);
      if (!dests.length) return ctx.fail('Aucun salon vocal dans cette catégorie.');
      const members = [...source.members.values()];
      if (!members.length) return ctx.fail('Aucun membre à déplacer.');
      let n = 0;
      for (const m of members) {
        const dest = dests[Math.floor(Math.random() * dests.length)];
        await m.voice.setChannel(dest, `Bringcc par ${ctx.author.tag}`).then(() => n++).catch(() => {});
      }
      return ctx.ok('Vocal', `**${n}** membre(s) déplacé(s) aléatoirement dans la catégorie **${ctx.guild.channels.cache.get(categoryId)?.name || 'inconnue'}**.`);
    }
  },
  {
    name: 'rolemove', description: 'Déplacer tous les membres ayant un rôle vers un salon vocal', category: 'vocal', usage: '<@role> [salon destination]',
    execute: async ctx => {
      if (!allowed(ctx, P.MoveMembers)) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role) return ctx.fail(`Utilisation : \`${ctx.prefix}rolemove <@role> [salon destination]\``);
      const dest = voiceArg(ctx, ctx.args[1]) || myChannel(ctx);
      if (!dest) return ctx.fail('Indique un salon vocal ou rejoins un salon vocal.');
      const members = voiceChannels(ctx.guild).flatMap(c => [...c.members.values()]).filter(m => m.roles.cache.has(role.id));
      if (!members.length) return ctx.fail(`Aucun membre avec le rôle **${role.name}** n'est en vocal.`);
      const n = await moveAll(members, dest, `Rolemove par ${ctx.author.tag}`);
      return ctx.ok('Vocal', `**${n}** membre(s) avec le rôle ${role} déplacé(s) vers <#${dest.id}>.`);
    }
  },
  {
    name: 'cleanup', description: "Déconnecter tous les membres d'un salon vocal ou du serveur", category: 'vocal', usage: '[all] [salon]',
    execute: async ctx => {
      if (!allowed(ctx, P.MoveMembers)) return deny(ctx);
      const first = String(ctx.args[0] || '').toLowerCase();
      const isAll = ['all', 'tous', 'serveur'].includes(first);
      const channel = isAll ? null : (voiceArg(ctx, ctx.args[0]) || myChannel(ctx));
      if (!isAll && !channel) return ctx.fail(`Utilisation : \`${ctx.prefix}cleanup <all|#salon>\` ou rejoins un salon vocal.`);
      const members = (isAll ? voiceChannels(ctx.guild) : [channel]).flatMap(c => [...c.members.values()]);
      if (!members.length) return ctx.fail('Aucun membre à déconnecter.');
      let n = 0;
      for (const m of members) await m.voice.disconnect(`Cleanup par ${ctx.author.tag}`).then(() => n++).catch(() => {});
      await logs.record(ctx.guild, { type: 'cleanup', userId: null, moderatorId: ctx.author.id, body: `${ctx.author} a utilisé \`cleanup\` : ${n} membre(s) déconnecté(s)` });
      return ctx.ok('Vocal', isAll ? `**${n}** membre(s) déconnecté(s) du serveur.` : `**${n}** membre(s) déconnecté(s) de <#${channel.id}>.`);
    }
  },
  {
    name: 'find', description: 'Trouver un membre dans un salon vocal du serveur', category: 'vocal', usage: '<@membre>',
    execute: async ctx => {
      if (!allowed(ctx, P.MoveMembers)) return deny(ctx);
      const member = await memberOf(ctx, ctx.args[0]);
      const channel = member.voice?.channel;
      if (!channel) return ctx.note('Vocal', `${member} n'est dans aucun salon vocal.`);
      return ctx.note('Vocal', `${member} est dans <#${channel.id}> (**${channel.members.size}** membre(s) dans le salon).`);
    }
  },
  {
    name: 'joinvoc', description: "Rejoindre le salon vocal d'un membre", category: 'vocal', usage: '<@membre>',
    execute: async ctx => {
      if (!allowed(ctx, P.MoveMembers)) return deny(ctx);
      const member = await memberOf(ctx, ctx.args[0]);
      const channel = member.voice?.channel;
      if (!channel) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      if (!ctx.member.voice.channelId) return ctx.fail('Tu dois être connecté à un salon vocal pour être déplacé.');
      if (voice.state(ctx.guild.id).antijoinvoc.includes(channel.id) && !voice.isOwnerLike(ctx.guild, ctx.author.id)) {
        return ctx.fail('Ce salon est protégé contre le joinvoc.');
      }
      await ctx.member.voice.setChannel(channel, 'Joinvoc');
      return ctx.ok('Vocal', `Tu as rejoint ${member} dans <#${channel.id}>.`);
    }
  },
  {
    name: 'wakeup', description: 'Déplacer un membre dans plusieurs salons vocaux pour le réveiller', category: 'vocal', usage: '<@membre> [nombre 1-15] [random|ordre]',
    execute: async ctx => {
      if (!allowed(ctx, P.MoveMembers)) return deny(ctx);
      const member = await memberOf(ctx, ctx.args[0]);
      const origin = member.voice?.channel;
      if (!origin) return ctx.fail("Ce membre n'est pas dans un salon vocal.");
      const count = Math.min(Math.max(parseInt(ctx.args[1], 10) || 5, 1), 15);
      const mode = ['ordre', 'order'].includes(String(ctx.args[2] || '').toLowerCase()) ? 'ordre' : 'random';
      const pool = voiceChannels(ctx.guild).filter(c => c.id !== origin.id && c.viewable);
      if (!pool.length) return ctx.fail('Il faut au moins un autre salon vocal.');
      await ctx.note('Réveil', `${member} est en train d'être réveillé (**${count}** déplacements).`);
      const ordered = [...pool].sort((a, b) => a.rawPosition - b.rawPosition);
      for (let n = 0; n < count; n++) {
        const dest = mode === 'ordre' ? ordered[n % ordered.length] : pool[Math.floor(Math.random() * pool.length)];
        const fresh = await ctx.guild.members.fetch(member.id).catch(() => null);
        if (!fresh?.voice?.channelId) break;
        await fresh.voice.setChannel(dest, `Wakeup par ${ctx.author.tag}`).catch(() => {});
        await sleep(900);
      }
      const last = await ctx.guild.members.fetch(member.id).catch(() => null);
      if (last?.voice?.channelId) await last.voice.setChannel(origin, 'Wakeup : retour au salon').catch(() => {});
    }
  },
  {
    name: 'antijoinvoc', description: 'Configurer les salons protégés contre le joinvoc', category: 'vocal', usage: '[add|remove|clear|list] [salon]',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild], { mod: true })) return deny(ctx);
      const st = voice.state(ctx.guild.id);
      const action = readAction(ctx.args[0]);
      const channel = voiceArg(ctx, ctx.args[1]) || myChannel(ctx);
      if (action === 'list') return ctx.note('Salons protégés contre le join vocal', listBody(st.antijoinvoc.map(id => `- <#${id}>`), 'Aucun salon répertorié.'));
      if (action === 'clear') {
        st.antijoinvoc = [];
        voice.save();
        return ctx.ok('Vocal', "Plus aucun salon n'est protégé contre le joinvoc.");
      }
      if (!channel) return ctx.fail('Indique un salon vocal ou rejoins-en un.');
      if (action === 'add') {
        if (st.antijoinvoc.includes(channel.id)) return ctx.fail('Ce salon est déjà protégé.');
        st.antijoinvoc.push(channel.id);
        voice.save();
        return ctx.ok('Vocal', `<#${channel.id}> est maintenant protégé contre le joinvoc.`);
      }
      if (!st.antijoinvoc.includes(channel.id)) return ctx.fail("Ce salon n'est pas protégé.");
      st.antijoinvoc = st.antijoinvoc.filter(id => id !== channel.id);
      voice.save();
      return ctx.ok('Vocal', `<#${channel.id}> n'est plus protégé contre le joinvoc.`);
    }
  },
  {
    name: 'blvoc', description: 'Gérer la blacklist vocale (membres ou rôles déconnectés des vocaux)', category: 'vocal', usage: '[add|remove|clear|list] [@rôle|@membre|ID]',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild], { mod: true })) return deny(ctx);
      const st = voice.state(ctx.guild.id);
      const action = readAction(ctx.args[0]);
      if (action === 'list') {
        return ctx.note('Blacklist vocale', listBody(st.blvoc.map(id => `- ${permissions.mentionId(ctx.guild, id)}`), 'Aucun élément dans la blacklist vocale.'));
      }
      if (action === 'clear') {
        st.blvoc = [];
        voice.save();
        return ctx.ok('Vocal', 'La blacklist vocale a été vidée.');
      }
      const targets = permissions.parseTargets(ctx.guild, ctx.args.slice(1).join(' '));
      if (!targets.length) return ctx.fail('Mentionne un rôle ou un membre (ou donne un ID).');
      if (action === 'add') {
        for (const t of targets) if (!st.blvoc.includes(t.id)) st.blvoc.push(t.id);
        voice.save();
        return ctx.ok('Vocal', `${targets.map(permissions.mention).join(', ')} ajouté à la blacklist vocale.`);
      }
      const removed = targets.filter(t => st.blvoc.includes(t.id));
      if (!removed.length) return ctx.fail("Cet élément n'est pas dans la blacklist vocale.");
      st.blvoc = st.blvoc.filter(id => !removed.some(t => t.id === id));
      voice.save();
      return ctx.ok('Vocal', `${removed.map(permissions.mention).join(', ')} retiré de la blacklist vocale.`);
    }
  },
  {
    name: 'voiceroles', description: 'Rôles ajoutés quand un membre rejoint un vocal, retirés quand il le quitte', category: 'vocal', usage: '[add|remove|clear|list] [@role]',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles], { mod: true })) return deny(ctx);
      const st = voice.state(ctx.guild.id);
      const action = readAction(ctx.args[0]);
      if (action === 'list') return ctx.note('Voiceroles', listBody(st.voiceroles.map(id => `- <@&${id}>`), 'Aucun rôle voicerole configuré.'));
      if (action === 'clear') {
        st.voiceroles = [];
        voice.save();
        return ctx.ok('Vocal', 'Tous les voiceroles ont été supprimés.');
      }
      const role = resolveRole(ctx.guild, ctx.args[1]);
      if (!role) return ctx.fail('Mentionne un rôle.');
      if (action === 'add') {
        if (role.managed || role.id === ctx.guild.id) return ctx.fail('Ce rôle ne peut pas être attribué.');
        if (!role.editable) return ctx.fail("Ce rôle est au-dessus de mon rôle le plus haut : je ne peux pas l'attribuer.");
        if (st.voiceroles.includes(role.id)) return ctx.fail('Ce rôle est déjà un voicerole.');
        st.voiceroles.push(role.id);
        voice.save();
        return ctx.ok('Vocal', `${role} sera donné en rejoignant un vocal et retiré en le quittant.`);
      }
      if (!st.voiceroles.includes(role.id)) return ctx.fail("Ce rôle n'est pas un voicerole.");
      st.voiceroles = st.voiceroles.filter(id => id !== role.id);
      voice.save();
      return ctx.ok('Vocal', `${role} n'est plus un voicerole.`);
    }
  },
  {
    name: 'tempvoice', description: 'Configurer les vocaux temporaires (salon source, panel, rôles, commandes)', category: 'vocal',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild], { mod: true })) return deny(ctx);
      return ctx.channel.send(tempvoice.renderSettings(ctx.guild, ctx.author.id, 'main'));
    }
  },
  {
    name: 'pv', description: 'Gérer ton salon vocal temporaire (rename, mute, kick, limit, transfer...)', category: 'vocal', usage: '<action> [valeur]',
    execute: async ctx => {
      const action = String(ctx.args[0] || '').toLowerCase();
      if (!action) return ctx.fail(`Utilisation : \`${ctx.prefix}pv <action> [valeur]\`. Actions : ${tempvoice.PV_COMMANDS.map(([k]) => k).join(', ')}.`);
      const value = ctx.args.slice(1).join(' ').trim();
      const channel = tempvoice.ownedChannel(ctx.guild, ctx.member);
      if (!channel) return ctx.fail('Vous devez être dans votre propre salon vocal temporaire pour utiliser cette commande.');
      try {
        const text = await tempvoice.perform(ctx.guild, channel, ctx.member, action, value);
        if (action === 'close') return;
        return ctx.ok('Vocal temporaire', text);
      } catch (e) {
        return ctx.fail(e.message);
      }
    }
  }
];
