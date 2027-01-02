// Commandes du système de niveaux et des sanctions automatiques (repris de Gestion V4).
// Chaque serveur a sa propre configuration.
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { parseId, resolveRole, resolveChannel, UserError, makeContext, friendlyError } = require('./levelcore');
const { parseDuration, roleAbove } = require('./slash-core');
const levels = require('./levels');
const warnsanctions = require('./warnsanctions');
const { fiche, note, quiet, clean } = require('./kit');
const pages = require('./pages');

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

const envoie = (ctx, p) => ctx.channel.send(p).catch(e => { console.error('[niveaux]', e); return null; });

// Les listes à pages : [titre, lignes, texte quand il n'y a rien].
function liste(guild, uid, kind) {
  const c = levels.config(guild.id);
  if (kind === 'gains') return ['Récompenses de niveau', c.rewards.slice().sort((a, b) => a.level - b.level).map(r => `**Niveau ${r.level} :** <@&${r.roleId}>`), '*aucune*'];
  if (kind === 'noxp') return ['Sans XP', [...c.noXpChannels.map(id => `<#${id}>`), ...c.noXpRoles.map(id => `<@&${id}>`)], '*aucun salon ni rôle*'];
  const me = levels.rankOf(guild.id, uid);
  return [`Classement de ${clean(guild.name, 80)}`, levels.ranking(guild.id).map((e, i) => `**${i + 1}.** <@${e.id}>, niveau ${levels.levelFromXp(e.xp).level} (${fmt(e.xp)} XP)`),
    'Personne n’a encore d’XP sur ce serveur.', me && `**Ta place :** ${me}`];
}
function listePage(guild, uid, kind, page = 0) {
  const [title, lignes, vide, avant] = liste(guild, uid, kind), t = pages.tranche(lignes, page);
  return fiche({ title, sub: avant || undefined, parts: [[t.list.join('\n') || vide, pages.numero(t)].filter(Boolean).join('\n')], rows: [pages.nav(p => `lvp:${uid}:${kind}:${p}`, t)] });
}
async function onInteraction(i) {
  const [, uid, kind, page] = i.customId.split(':');
  if (i.user.id !== uid) return i.reply(quiet(note('Ce menu ne t’appartient pas.')));
  return i.update(listePage(i.guild, uid, kind, page));
}

function overview(ctx) {
  const c = levels.config(ctx.guild.id);
  const p = ctx.prefix;
  const where = c.channelId === 'off' ? 'désactivées' : c.channelId ? `<#${c.channelId}>` : 'dans le salon du message';
  const gains = liste(ctx.guild, ctx.author.id, 'gains')[1], noxp = liste(ctx.guild, ctx.author.id, 'noxp')[1];
  return envoie(ctx, fiche({
    title: 'Niveaux', sub: c.enabled ? 'Activés : les membres gagnent de l’XP en écrivant.' : 'Désactivés.',
    parts: [
      `**Gain d’XP**\n**Par message :** ${c.xpMin} à ${c.xpMax}\n**Délai entre deux gains :** ${c.cooldown} s\n**Sans XP :** ${noxp.length ? `${noxp.slice(0, 10).join(' ')}${noxp.length > 10 ? ` et ${noxp.length - 10} de plus` : ''}` : '*aucun*'}`,
      `**Annonces**\n**Salon :** ${where}\n**Message :** ${clean(c.message, 500)}`,
      `**Récompenses**\n${gains.slice(0, 10).join('\n') || '*aucune*'}${gains.length > 10 ? `\n-# ${gains.length - 10} de plus avec \`${p}levelreward list\`` : ''}\n**Anciens rôles :** ${c.stack ? 'gardés' : 'seul le plus haut reste'}`,
      `-# \`${p}levels on/off\`, \`${p}levelchannel\`, \`${p}levelmessage\`, \`${p}levelreward\`, \`${p}levelstack\`, \`${p}noxp\`, \`${p}xprate\``,
    ],
  }));
}

const LIST = [
  {
    name: 'rank', description: 'Afficher le niveau et l\'XP d\'un membre', category: 'levels', usage: '[@membre]',
    execute: async ctx => {
      const member = await memberOf(ctx, ctx.args[0]);
      const d = levels.userData(ctx.guild.id, member.id);
      const l = levels.levelFromXp(d.xp);
      const pos = levels.rankOf(ctx.guild.id, member.id);
      return envoie(ctx, fiche({
        title: `Niveau de ${clean(member.displayName, 80)}`, side: member.displayAvatarURL?.({ size: 256 }),
        parts: [
          `**Niveau :** ${l.level}\n**Classement :** ${pos ? `${pos}` : '*pas encore classé*'}\n**Messages comptés :** ${fmt(d.messages)}`,
          `**XP :** ${fmt(l.current)} sur ${fmt(l.needed)}\n${bar(l.current, l.needed)} ${Math.floor((l.current / l.needed) * 100)} %\n-# ${fmt(d.xp)} XP au total`,
          !levels.config(ctx.guild.id).enabled && '-# Les niveaux sont désactivés sur ce serveur.',
        ],
      }));
    }
  },
  {
    name: 'leaderboard', description: 'Afficher le classement des niveaux du serveur', category: 'levels', usage: '[page]',
    execute: ctx => envoie(ctx, listePage(ctx.guild, ctx.author.id, 'top', (parseInt(ctx.args[0], 10) || 1) - 1))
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
        return envoie(ctx, listePage(ctx.guild, ctx.author.id, 'gains'));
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
      if (roleAbove(ctx, role)) return ctx.fail('Ce rôle est au-dessus ou égal à ton rôle le plus haut.');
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
        return envoie(ctx, listePage(ctx.guild, ctx.author.id, 'noxp'));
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
  {
    name: 'warnsanction', description: 'Sanctions automatiques après X avertissements', category: 'moderation', perms: [P.ManageGuild], usage: '[on|off|add <nombre> <mute durée|kick|ban>|remove <nombre>|clear]',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const gid = ctx.guild.id;
      const sub = (ctx.args[0] || '').toLowerCase();
      const show = (title = 'Sanctions automatiques') => {
        const c = warnsanctions.config(gid);
        const p = ctx.prefix;
        const rules = c.rules.map(r => `**${r.count} avertissement${r.count > 1 ? 's' : ''} :** ${warnsanctions.ruleLabel(r)}`).join('\n') || '*aucun palier*';
        return envoie(ctx, fiche({
          title, sub: c.enabled ? 'Activées.' : 'Désactivées.',
          parts: [`**Paliers**\n${rules}`, `-# \`${p}warnsanction add 3 mute 1h\`, \`${p}warnsanction add 5 kick\`, \`${p}warnsanction remove 3\`, \`${p}warnsanction on/off\``],
        }));
      };
      if (!sub || sub === 'list') return show();
      if (sub === 'on' || sub === 'off') { warnsanctions.setConfig(gid, { enabled: sub === 'on' }); return show(sub === 'on' ? 'Sanctions automatiques activées' : 'Sanctions automatiques désactivées'); }
      if (sub === 'clear') { warnsanctions.setConfig(gid, { rules: [] }); return show('Paliers supprimés'); }
      if (sub === 'remove' || sub === 'del') {
        const n = Number(ctx.args[1]);
        const c = warnsanctions.config(gid);
        if (!c.rules.some(r => r.count === n)) return ctx.fail('Aucun palier pour ce nombre. Exemple : `+warnsanction remove 3`');
        warnsanctions.setConfig(gid, { rules: c.rules.filter(r => r.count !== n) });
        return show('Palier retiré');
      }
      if (sub === 'add') {
        const n = Number(ctx.args[1]);
        const action = (ctx.args[2] || '').toLowerCase();
        if (!Number.isInteger(n) || n < 1 || n > 100 || !warnsanctions.ACTIONS.includes(action)) return ctx.fail('Utilisation : `+warnsanction add <nombre> <mute durée|kick|ban>`\nExemple : `+warnsanction add 3 mute 1h`');
        const rule = { count: n, action };
        if (action === 'mute') {
          const ms = parseDuration(ctx.args[3] || '1h');
          if (!ms || ms < 60000 || ms > warnsanctions.MAX_MUTE) return ctx.fail('Durée de mute invalide (entre `1m` et `28j`).');
          rule.duration = ms;
        }
        const c = warnsanctions.config(gid);
        const rules = c.rules.filter(r => r.count !== n);
        if (rules.length >= warnsanctions.MAX_RULES) return ctx.fail(`${warnsanctions.MAX_RULES} paliers maximum.`);
        warnsanctions.setConfig(gid, { enabled: true, rules: [...rules, rule] });
        return show('Palier enregistré');
      }
      return show();
    }
  },
];

const BY_NAME = new Map(LIST.map(c => [c.name, c]));
const COMMANDS = LIST.map(c => c.name);
const handles = name => BY_NAME.has(name);

async function run(message, name, args, prefix) {
  const cmd = BY_NAME.get(name);
  if (!cmd) return false;
  const ctx = makeContext(message, prefix || '+', args);
  try {
    await cmd.execute(ctx);
  } catch (e) {
    if (!(e instanceof UserError)) console.error(`[+${name}]`, e);
    await ctx.fail(friendlyError(e)).catch(() => {});
  }
  return true;
}

// Lignes pour le menu d'aide (+help).
const helpLines = (category) => LIST.filter(c => (category === 'levels' ? c.category === 'levels' : c.category !== 'levels'))
  .map(c => ({ name: `+${c.name}${c.usage ? ` ${c.usage}` : ''}`, desc: c.description }));

module.exports = { COMMANDS, handles, run, helpLines, LIST, onInteraction };
