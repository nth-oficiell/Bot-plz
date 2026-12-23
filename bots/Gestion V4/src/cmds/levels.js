// Commandes du système de niveaux. Chaque serveur a sa propre configuration et ses propres XP.
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { parseId, resolveRole, resolveChannel, UserError } = require('../core');
const levels = require('../levels');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
const manage = ctx => ctx.can([P.ManageGuild]);
const fmt = n => Number(n).toLocaleString('fr-FR');

function bar(current, needed, size = 14) {
  const filled = Math.round((current / needed) * size);
  return '▰'.repeat(filled) + '▱'.repeat(size - filled);
}

async function memberOf(ctx, arg, fallbackSelf = true) {
  if (!arg) {
    if (fallbackSelf) return ctx.member;
    throw new UserError('Mentionne un membre.');
  }
  const id = parseId(arg);
  const m = id ? await ctx.guild.members.fetch(id).catch(() => null) : null;
  if (!m) throw new UserError("Ce membre n'est pas sur le serveur.");
  if (m.user.bot) throw new UserError('Les bots ne gagnent pas d\'XP.');
  return m;
}

function overview(ctx) {
  const c = levels.config(ctx.guild.id);
  const p = ctx.prefix;
  const where = c.channelId === 'off' ? 'Désactivées' : c.channelId ? `<#${c.channelId}>` : 'Dans le salon du message';
  const rewards = c.rewards.length ? c.rewards.map(r => `Niveau ${r.level} → <@&${r.roleId}>`).join('\n') : 'Aucune';
  const noxp = [...c.noXpChannels.map(id => `<#${id}>`), ...c.noXpRoles.map(id => `<@&${id}>`)];
  return ctx.note('Système de niveaux', [
    `**État :** ${c.enabled ? 'Activé' : 'Désactivé'}`,
    `**XP par message :** ${c.xpMin} à ${c.xpMax} (une fois toutes les ${c.cooldown} s)`,
    `**Annonces :** ${where}`,
    `**Message :** ${c.message}`,
    `**Garder les anciens rôles :** ${c.stack ? 'Oui' : 'Non, seulement le plus haut'}`,
    `**Sans XP :** ${noxp.length ? noxp.join(', ') : 'Aucun'}`,
    '',
    `**Récompenses :**\n${rewards}`,
    '',
    `-# \`${p}levels on/off\` · \`${p}levelchannel\` · \`${p}levelmessage\` · \`${p}levelreward\` · \`${p}levelstack\` · \`${p}noxp\` · \`${p}xprate\``,
  ].join('\n'));
}

module.exports = [
  {
    name: 'rank', description: 'Afficher le niveau et l\'XP d\'un membre', category: 'levels', usage: '[@membre]',
    execute: async ctx => {
      const member = await memberOf(ctx, ctx.args[0]);
      const d = levels.userData(ctx.guild.id, member.id);
      const l = levels.levelFromXp(d.xp);
      const pos = levels.rankOf(ctx.guild.id, member.id);
      const off = levels.config(ctx.guild.id).enabled ? '' : '\n-# Le système de niveaux est désactivé sur ce serveur.';
      return ctx.send({
        title: `Niveau de ${member.displayName}`,
        body: [
          `**Niveau :** ${l.level}`,
          `**Classement :** ${pos ? `#${pos}` : 'Pas encore classé'}`,
          `**XP :** ${fmt(l.current)} / ${fmt(l.needed)} (total ${fmt(d.xp)})`,
          `${bar(l.current, l.needed)} ${Math.floor((l.current / l.needed) * 100)} %`,
          `**Messages comptés :** ${fmt(d.messages)}`,
        ].join('\n') + off,
        thumbnail: member.displayAvatarURL?.({ size: 256, extension: 'png' }),
      });
    }
  },
  {
    name: 'leaderboard', description: 'Afficher le classement des niveaux du serveur', category: 'levels', usage: '[page]',
    execute: ctx => {
      const all = levels.ranking(ctx.guild.id);
      if (!all.length) return ctx.note('Classement', 'Personne n\'a encore d\'XP sur ce serveur.');
      const pages = Math.ceil(all.length / 10);
      const page = Math.min(Math.max(parseInt(ctx.args[0], 10) || 1, 1), pages);
      const lines = all.slice((page - 1) * 10, page * 10).map((e, i) => {
        const n = (page - 1) * 10 + i + 1;
        const medal = n === 1 ? '🥇' : n === 2 ? '🥈' : n === 3 ? '🥉' : `**${n}.**`;
        return `${medal} <@${e.id}> · niveau **${levels.levelFromXp(e.xp).level}** · ${fmt(e.xp)} XP`;
      });
      const me = levels.rankOf(ctx.guild.id, ctx.author.id);
      return ctx.note(`Classement de ${ctx.guild.name}`, `${lines.join('\n')}\n\n-# Page ${page}/${pages}${me ? ` · Ta place : #${me}` : ''}`);
    }
  },
  {
    name: 'levels', description: 'Voir la config des niveaux, ou les activer / désactiver', category: 'levels', perms: [P.ManageGuild], usage: '[on|off]',
    execute: ctx => {
      const a = String(ctx.args[0] || '').toLowerCase();
      if (!a) return overview(ctx);
      if (!manage(ctx)) return deny(ctx);
      if (!['on', 'off'].includes(a)) return ctx.fail(`Utilisation : \`${ctx.prefix}levels [on|off]\``);
      levels.setConfig(ctx.guild.id, { enabled: a === 'on' });
      return ctx.ok('Niveaux', a === 'on' ? 'Le système de niveaux est **activé**. Les membres gagnent de l\'XP en écrivant.' : 'Le système de niveaux est **désactivé**. Les XP sont gardés.');
    }
  },
  {
    name: 'levelchannel', description: 'Choisir où annoncer les passages de niveau', category: 'levels', perms: [P.ManageGuild], usage: '<#salon|ici|off>',
    execute: ctx => {
      if (!manage(ctx)) return deny(ctx);
      const a = String(ctx.args[0] || '').toLowerCase();
      if (a === 'off') { levels.setConfig(ctx.guild.id, { channelId: 'off' }); return ctx.ok('Annonces de niveau', 'Les passages de niveau ne seront plus annoncés.'); }
      if (a === 'ici' || a === 'here' || a === 'reset') { levels.setConfig(ctx.guild.id, { channelId: null }); return ctx.ok('Annonces de niveau', 'Annonce dans le salon où le membre a écrit.'); }
      const ch = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!ch) return ctx.fail(`Utilisation : \`${ctx.prefix}levelchannel <#salon|ici|off>\``);
      levels.setConfig(ctx.guild.id, { channelId: ch.id });
      return ctx.ok('Annonces de niveau', `Les passages de niveau seront annoncés dans <#${ch.id}>.`);
    }
  },
  {
    name: 'levelmessage', description: 'Changer le message de passage de niveau', category: 'levels', perms: [P.ManageGuild], usage: '<message|reset>',
    execute: ctx => {
      if (!manage(ctx)) return deny(ctx);
      const text = ctx.args.join(' ').trim();
      if (!text) return ctx.fail(`Utilisation : \`${ctx.prefix}levelmessage <message>\`\nVariables : \`{user}\`, \`{username}\`, \`{level}\`, \`{server}\``);
      const message = text.toLowerCase() === 'reset' ? levels.DEFAULT_MESSAGE : text;
      const c = levels.setConfig(ctx.guild.id, { message });
      return ctx.ok('Message de niveau', `Aperçu :\n${levels.fill(c.message, ctx.member, 5)}`);
    }
  },
  {
    name: 'levelreward', description: 'Donner un rôle quand un membre atteint un niveau', category: 'levels', perms: [P.ManageGuild], usage: '<add|remove|list|clear> [niveau] [@role]',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const action = String(ctx.args[0] || 'list').toLowerCase();
      const c = levels.config(ctx.guild.id);
      if (action === 'list') {
        return ctx.note('Récompenses de niveau', c.rewards.length ? c.rewards.map(r => `Niveau **${r.level}** → <@&${r.roleId}>`).join('\n') : 'Aucune récompense.');
      }
      if (action === 'clear') { levels.setConfig(ctx.guild.id, { rewards: [] }); return ctx.ok('Récompenses de niveau', 'Toutes les récompenses ont été retirées.'); }
      const level = parseInt(ctx.args[1], 10);
      if (!Number.isInteger(level) || level < 1 || level > 500) return ctx.fail(`Utilisation : \`${ctx.prefix}levelreward ${action} <niveau 1-500>${action === 'add' ? ' <@role>' : ''}\``);
      if (action === 'remove') {
        if (!c.rewards.some(r => r.level === level)) return ctx.fail(`Aucune récompense au niveau ${level}.`);
        levels.setConfig(ctx.guild.id, { rewards: c.rewards.filter(r => r.level !== level) });
        return ctx.ok('Récompense retirée', `Plus de rôle donné au niveau ${level}.`);
      }
      if (action !== 'add') return ctx.fail(`Utilisation : \`${ctx.prefix}levelreward <add|remove|list|clear> [niveau] [@role]\``);
      const role = resolveRole(ctx.guild, ctx.args[2]);
      if (!role || role.id === ctx.guild.id) return ctx.fail('Rôle introuvable.');
      if (role.managed || !role.editable) return ctx.fail('Je ne peux pas donner ce rôle (géré par une intégration ou au-dessus de mon rôle).');
      if (c.rewards.length >= 25 && !c.rewards.some(r => r.level === level)) return ctx.fail('Maximum 25 récompenses.');
      levels.setConfig(ctx.guild.id, { rewards: [...c.rewards.filter(r => r.level !== level), { level, roleId: role.id }] });
      return ctx.ok('Récompense ajoutée', `<@&${role.id}> sera donné au niveau **${level}**.`);
    }
  },
  {
    name: 'levelstack', description: 'Garder tous les rôles de niveau ou seulement le plus haut', category: 'levels', perms: [P.ManageGuild], usage: '<on|off>',
    execute: ctx => {
      if (!manage(ctx)) return deny(ctx);
      const a = String(ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(a)) return ctx.fail(`Utilisation : \`${ctx.prefix}levelstack <on|off>\`\n\`on\` : le membre garde tous ses rôles de niveau. \`off\` : seulement le plus haut.`);
      levels.setConfig(ctx.guild.id, { stack: a === 'on' });
      return ctx.ok('Rôles de niveau', a === 'on' ? 'Les membres gardent tous leurs rôles de niveau.' : 'Les membres gardent seulement leur rôle de niveau le plus haut.');
    }
  },
  {
    name: 'noxp', description: 'Salons ou rôles qui ne gagnent pas d\'XP', category: 'levels', perms: [P.ManageGuild], usage: '<add|remove|list|clear> [#salon|@role]',
    execute: ctx => {
      if (!manage(ctx)) return deny(ctx);
      const action = String(ctx.args[0] || 'list').toLowerCase();
      const c = levels.config(ctx.guild.id);
      if (action === 'list') {
        const all = [...c.noXpChannels.map(id => `<#${id}>`), ...c.noXpRoles.map(id => `<@&${id}>`)];
        return ctx.note('Sans XP', all.length ? all.join('\n') : 'Aucun salon ni rôle.');
      }
      if (action === 'clear') { levels.setConfig(ctx.guild.id, { noXpChannels: [], noXpRoles: [] }); return ctx.ok('Sans XP', 'Liste vidée.'); }
      if (!['add', 'remove'].includes(action)) return ctx.fail(`Utilisation : \`${ctx.prefix}noxp <add|remove|list|clear> [#salon|@role]\``);
      const ch = resolveChannel(ctx.guild, ctx.args[1]);
      const role = ch ? null : resolveRole(ctx.guild, ctx.args[1]);
      if (!ch && !role) return ctx.fail('Donne un salon, une catégorie ou un rôle.');
      const key = ch ? 'noXpChannels' : 'noXpRoles';
      const id = (ch || role).id;
      const list = new Set(c[key]);
      if (action === 'add') list.add(id); else list.delete(id);
      levels.setConfig(ctx.guild.id, { [key]: [...list].slice(0, 50) });
      const label = ch ? `<#${id}>` : `<@&${id}>`;
      return ctx.ok('Sans XP', action === 'add' ? `${label} ne gagne plus d'XP.` : `${label} gagne de nouveau de l'XP.`);
    }
  },
  {
    name: 'xprate', description: 'Régler l\'XP gagné par message et le délai entre deux gains', category: 'levels', perms: [P.ManageGuild], usage: '<min> <max> [délai en secondes]',
    execute: ctx => {
      if (!manage(ctx)) return deny(ctx);
      const [min, max, cd] = ctx.args.map(a => parseInt(a, 10));
      if (!Number.isInteger(min) || !Number.isInteger(max)) return ctx.fail(`Utilisation : \`${ctx.prefix}xprate <min> <max> [délai en secondes]\` (ex : \`${ctx.prefix}xprate 15 25 60\`)`);
      const patch = { xpMin: min, xpMax: max };
      if (Number.isInteger(cd)) patch.cooldown = cd;
      const c = levels.setConfig(ctx.guild.id, patch);
      return ctx.ok('Gain d\'XP', `Chaque message rapporte **${c.xpMin} à ${c.xpMax} XP**, au maximum une fois toutes les **${c.cooldown} s**.`);
    }
  },
  {
    name: 'setlevel', description: 'Mettre un membre à un niveau précis', category: 'levels', perms: [P.ManageGuild], usage: '<@membre> <niveau>',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const member = await memberOf(ctx, ctx.args[0], false);
      const level = parseInt(ctx.args[1], 10);
      if (!Number.isInteger(level) || level < 0 || level > 500) return ctx.fail(`Utilisation : \`${ctx.prefix}setlevel <@membre> <niveau 0-500>\``);
      await levels.setXp(member, levels.totalForLevel(level));
      return ctx.ok('Niveau modifié', `<@${member.id}> est maintenant **niveau ${level}**.`);
    }
  },
  {
    name: 'addxp', description: 'Ajouter ou retirer de l\'XP à un membre', category: 'levels', perms: [P.ManageGuild], usage: '<@membre> <xp (négatif pour retirer)>',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const member = await memberOf(ctx, ctx.args[0], false);
      const amount = parseInt(ctx.args[1], 10);
      if (!Number.isInteger(amount) || !amount) return ctx.fail(`Utilisation : \`${ctx.prefix}addxp <@membre> <xp>\` (ex : \`500\` ou \`-200\`)`);
      const l = await levels.setXp(member, levels.userData(ctx.guild.id, member.id).xp + amount);
      return ctx.ok('XP modifié', `${amount > 0 ? `+${fmt(amount)}` : fmt(amount)} XP pour <@${member.id}> : niveau **${l.level}**.`);
    }
  },
  {
    name: 'resetxp', description: 'Remettre à zéro l\'XP d\'un membre ou de tout le serveur', category: 'levels', perms: [P.ManageGuild], usage: '<@membre|all confirmer>',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      if (String(ctx.args[0] || '').toLowerCase() === 'all') {
        if (String(ctx.args[1] || '').toLowerCase() !== 'confirmer') return ctx.fail(`Cette action efface l'XP de tout le serveur. Tape \`${ctx.prefix}resetxp all confirmer\`.`);
        levels.resetAll(ctx.guild.id);
        return ctx.ok('XP remis à zéro', 'L\'XP de tous les membres a été effacé.');
      }
      const member = await memberOf(ctx, ctx.args[0], false);
      await levels.setXp(member, 0);
      return ctx.ok('XP remis à zéro', `L'XP de <@${member.id}> a été effacé.`);
    }
  },
];
