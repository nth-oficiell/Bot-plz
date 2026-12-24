// Commandes communauté : anniversaires, starboard, messages programmés, alertes YouTube, rappel de bump.
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { parseId, resolveRole, resolveChannel } = require('../core');
const community = require('../community');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
const manage = ctx => ctx.can([P.ManageGuild]);
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const DAYS = { lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6, dimanche: 7 };
const DAY_NAMES = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const ts = t => `<t:${Math.floor(t / 1000)}:R>`;
const hhmm = (h, m) => `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`;

function scheduleLabel(s) {
  if (s.every === 'heure') return `toutes les heures à :${String(s.minute).padStart(2, '0')}`;
  if (s.every === 'semaine') return `chaque ${DAY_NAMES[s.weekday]} à ${hhmm(s.hour, s.minute)}`;
  return `tous les jours à ${hhmm(s.hour, s.minute)}`;
}

module.exports = [
  {
    name: 'anniv', description: 'Enregistrer ton anniversaire ou voir celui d\'un membre', category: 'community', usage: '[JJ/MM | del | @membre]',
    execute: async ctx => {
      const c = community.cfg(ctx.guild.id);
      const a = String(ctx.args[0] || '').toLowerCase();
      if (a === 'del' || a === 'supprimer' || a === 'remove') {
        delete c.birthdays[ctx.author.id];
        community.save();
        return ctx.ok('Anniversaire', 'Ton anniversaire a été retiré de ce serveur.');
      }
      const md = community.parseBirthday(ctx.args[0]);
      if (md) {
        c.birthdays[ctx.author.id] = md;
        community.save();
        const n = community.daysUntil(md);
        return ctx.ok('Anniversaire enregistré', `Ton anniversaire : **${community.fmtBirthday(md)}**${n === 0 ? ' (c\'est aujourd\'hui !)' : `, dans ${n} jour${n > 1 ? 's' : ''}`}.${c.bday.channelId ? '' : `\n-# Aucun salon d'annonce n'est réglé : un admin peut le faire avec \`${ctx.prefix}annivconfig #salon\`.`}`);
      }
      const id = parseId(ctx.args[0]) || ctx.author.id;
      if (ctx.args[0] && !parseId(ctx.args[0])) return ctx.fail(`Utilisation : \`${ctx.prefix}anniv 14/03\` pour enregistrer le tien, ou \`${ctx.prefix}anniv @membre\`.`);
      const got = c.birthdays[id];
      if (!got) return ctx.note('Anniversaire', id === ctx.author.id ? `Tu n'as pas encore enregistré ton anniversaire. Exemple : \`${ctx.prefix}anniv 14/03\`.` : `<@${id}> n'a pas enregistré son anniversaire.`);
      const n = community.daysUntil(got);
      return ctx.note('Anniversaire', `<@${id}> : **${community.fmtBirthday(got)}**${n === 0 ? ' 🎂 c\'est aujourd\'hui !' : `, dans ${n} jour${n > 1 ? 's' : ''}`}.`);
    }
  },
  {
    name: 'annivs', description: 'Voir les prochains anniversaires du serveur', category: 'community', usage: '',
    execute: async ctx => {
      const c = community.cfg(ctx.guild.id);
      const list = Object.entries(c.birthdays).map(([id, md]) => ({ id, md, n: community.daysUntil(md) })).sort((a, b) => a.n - b.n).slice(0, 15);
      if (!list.length) return ctx.note('Anniversaires', `Personne n'a encore enregistré son anniversaire. \`${ctx.prefix}anniv 14/03\` pour commencer.`);
      return ctx.note(`Prochains anniversaires (${Object.keys(c.birthdays).length})`, list.map(x => `**${community.fmtBirthday(x.md)}** · <@${x.id}> · ${x.n === 0 ? '🎂 aujourd\'hui' : `dans ${x.n} j`}`).join('\n'));
    }
  },
  {
    name: 'annivconfig', description: 'Régler les annonces d\'anniversaire', category: 'community', perms: [P.ManageGuild], usage: '<#salon|off> | role <@rôle|off> | message <texte> | heure <0-23>',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const c = community.cfg(ctx.guild.id);
      const b = c.bday;
      const a = String(ctx.args[0] || '').toLowerCase();
      const rest = ctx.args.slice(1).join(' ').trim();
      const show = () => ctx.note('Anniversaires', [
        `**Salon :** ${b.channelId ? `<#${b.channelId}>` : 'aucun (annonces coupées)'}`,
        `**Rôle du jour :** ${b.roleId ? `<@&${b.roleId}>` : 'aucun'}`,
        `**Heure :** ${b.hour}h (heure de Paris)`,
        `**Message :** ${b.message}`,
        '',
        `-# \`${ctx.prefix}annivconfig #salon\` · \`role @rôle\` · \`message 🎂 Bon anniv {user} !\` · \`heure 9\` · \`off\``,
      ].join('\n'));
      if (!a) return show();
      if (a === 'off') { b.channelId = null; community.save(); return ctx.ok('Anniversaires', 'Les annonces d\'anniversaire sont coupées.'); }
      if (a === 'role' || a === 'rôle') {
        if (rest.toLowerCase() === 'off') { b.roleId = null; community.save(); return ctx.ok('Anniversaires', 'Plus de rôle d\'anniversaire.'); }
        const role = resolveRole(ctx.guild, rest);
        if (!role || role.managed || role.id === ctx.guild.id) return ctx.fail('Rôle introuvable ou impossible à donner.');
        b.roleId = role.id; community.save();
        return ctx.ok('Anniversaires', `Le rôle <@&${role.id}> sera donné pour la journée.`);
      }
      if (a === 'message') {
        if (!rest) return ctx.fail('Variables : `{user}`, `{username}`, `{server}`.');
        b.message = rest.slice(0, 500); community.save();
        return ctx.ok('Anniversaires', `Aperçu : ${b.message.replaceAll('{user}', `<@${ctx.author.id}>`).replaceAll('{username}', ctx.author.username).replaceAll('{server}', ctx.guild.name)}`);
      }
      if (a === 'heure') {
        const h = Number(rest);
        if (!Number.isInteger(h) || h < 0 || h > 23) return ctx.fail('Heure entre 0 et 23.');
        b.hour = h; community.save();
        return ctx.ok('Anniversaires', `Annonces à **${h}h** (heure de Paris).`);
      }
      const ch = resolveChannel(ctx.guild, ctx.args[0], TEXT);
      if (!ch) return show();
      b.channelId = ch.id;
      b.lastDay = community.parisParts().h >= b.hour ? community.parisParts().day : b.lastDay;
      community.save();
      return ctx.ok('Anniversaires', `Les anniversaires seront souhaités dans <#${ch.id}> à ${b.hour}h.`);
    }
  },
  {
    name: 'starboard', description: 'Reposter les messages les plus étoilés dans un salon', category: 'community', perms: [P.ManageGuild], usage: '<#salon|off> | emoji <emoji> | seuil <nombre>',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const s = community.cfg(ctx.guild.id).star;
      const a = String(ctx.args[0] || '').toLowerCase();
      const v = ctx.args.slice(1).join(' ').trim();
      if (!a) return ctx.note('Starboard', `**Salon :** ${s.channelId ? `<#${s.channelId}>` : 'aucun (coupé)'}\n**Emoji :** ${s.emoji}\n**Seuil :** ${s.threshold} réactions\n\n-# \`${ctx.prefix}starboard #salon\` · \`emoji ⭐\` · \`seuil 3\` · \`off\``);
      if (a === 'off') { s.channelId = null; community.save(); return ctx.ok('Starboard', 'Le starboard est coupé.'); }
      if (a === 'seuil') {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 50) return ctx.fail('Seuil entre 1 et 50.');
        s.threshold = n; community.save();
        return ctx.ok('Starboard', `Un message part au starboard à **${n}** ${s.emoji}.`);
      }
      if (a === 'emoji') {
        const custom = v.match(/^<a?:\w{2,32}:(\d{17,20})>$/);
        if (!v || (!custom && (v.length > 8 || /\s|\w/.test(v)))) return ctx.fail('Donne un seul emoji, par exemple ⭐.');
        s.emoji = v; community.save();
        return ctx.ok('Starboard', `Emoji du starboard : ${v}`);
      }
      const ch = resolveChannel(ctx.guild, ctx.args[0], TEXT);
      if (!ch) return ctx.fail(`Utilisation : \`${ctx.prefix}starboard #salon\``);
      s.channelId = ch.id; community.save();
      return ctx.ok('Starboard', `Les messages qui atteignent **${s.threshold}** ${s.emoji} seront repostés dans <#${ch.id}>.`);
    }
  },
  {
    name: 'annonce', description: 'Programmer un message envoyé tout seul (chaque jour, semaine ou heure)', category: 'community', perms: [P.ManageGuild], usage: 'add <#salon> <jour|semaine <jour>|heure> <HH:MM> <texte> | list | del <n>',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const c = community.cfg(ctx.guild.id);
      const a = String(ctx.args[0] || 'list').toLowerCase();
      const usage = `Utilisation :\n\`${ctx.prefix}annonce add #salon jour 18:00 <texte>\`\n\`${ctx.prefix}annonce add #salon semaine lundi 09:30 <texte>\`\n\`${ctx.prefix}annonce add #salon heure :15 <texte>\``;
      if (a === 'list' || a === 'liste') {
        if (!c.schedules.length) return ctx.note('Messages programmés', `Aucun message programmé.\n\n${usage}`);
        return ctx.note(`Messages programmés (${c.schedules.length}/${community.MAX_SCHEDULES})`, c.schedules.map((s, i) => `**${i + 1}.** <#${s.channelId}> · ${scheduleLabel(s)} · prochain ${ts(s.next)}\n> ${s.text.slice(0, 100).replace(/\n/g, ' ')}`).join('\n') + `\n\n-# \`${ctx.prefix}annonce del <numéro>\` pour en retirer un.`);
      }
      if (a === 'del' || a === 'supprimer' || a === 'remove') {
        const n = Number(ctx.args[1]);
        const s = c.schedules[n - 1];
        if (!s) return ctx.fail(`Numéro invalide. Regarde \`${ctx.prefix}annonce list\`.`);
        c.schedules.splice(n - 1, 1); community.save();
        return ctx.ok('Message programmé retiré', `${scheduleLabel(s)} dans <#${s.channelId}>.`);
      }
      if (a !== 'add' && a !== 'ajouter') return ctx.fail(usage);
      if (c.schedules.length >= community.MAX_SCHEDULES) return ctx.fail(`${community.MAX_SCHEDULES} messages programmés maximum.`);
      const ch = resolveChannel(ctx.guild, ctx.args[1], TEXT);
      if (!ch) return ctx.fail(usage);
      let i = 2;
      const every = { jour: 'jour', jours: 'jour', quotidien: 'jour', semaine: 'semaine', hebdo: 'semaine', heure: 'heure', horaire: 'heure' }[String(ctx.args[i++] || '').toLowerCase()];
      if (!every) return ctx.fail(usage);
      let weekday = null;
      if (every === 'semaine') { weekday = DAYS[String(ctx.args[i++] || '').toLowerCase()]; if (!weekday) return ctx.fail('Jour de la semaine invalide (lundi … dimanche).'); }
      const time = String(ctx.args[i++] || '');
      const m = every === 'heure' ? time.match(/^:?(\d{1,2})$/) : time.match(/^(\d{1,2})[:h](\d{2})$/i);
      const hour = every === 'heure' ? 0 : Number(m?.[1]);
      const minute = every === 'heure' ? Number(m?.[1]) : Number(m?.[2]);
      if (!m || hour > 23 || minute > 59) return ctx.fail(every === 'heure' ? 'Minute invalide, par exemple `:15`.' : 'Heure invalide, par exemple `18:00`.');
      const text = ctx.args.slice(i).join(' ').trim();
      if (!text) return ctx.fail('Ajoute le texte du message.');
      const s = { id: Math.random().toString(36).slice(2, 8), channelId: ch.id, text: text.slice(0, 2000), every, hour, minute, weekday };
      s.next = community.nextRun(s);
      c.schedules.push(s); community.save();
      return ctx.ok('Message programmé', `Dans <#${ch.id}>, ${scheduleLabel(s)} (heure de Paris).\nPremier envoi ${ts(s.next)}.`);
    }
  },
  {
    name: 'youtube', description: 'Annoncer les nouvelles vidéos d\'une chaîne YouTube', category: 'community', perms: [P.ManageGuild], usage: 'add <lien|@chaîne> <#salon> [@rôle] | list | del <n>',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const c = community.cfg(ctx.guild.id);
      const a = String(ctx.args[0] || 'list').toLowerCase();
      const usage = `Utilisation : \`${ctx.prefix}youtube add https://youtube.com/@chaine #salon [@rôle]\``;
      if (a === 'list' || a === 'liste') {
        if (!c.yt.length) return ctx.note('Alertes YouTube', `Aucune chaîne suivie.\n${usage}`);
        return ctx.note(`Alertes YouTube (${c.yt.length}/${community.MAX_YT})`, c.yt.map((y, i) => `**${i + 1}.** ${y.name} → <#${y.channelId}>${y.roleId ? ` · ping <@&${y.roleId}>` : ''}`).join('\n') + `\n\n-# Vérifié toutes les 10 minutes. \`${ctx.prefix}youtube del <numéro>\` pour en retirer une.`);
      }
      if (a === 'del' || a === 'supprimer' || a === 'remove') {
        const n = Number(ctx.args[1]);
        const y = c.yt[n - 1];
        if (!y) return ctx.fail(`Numéro invalide. Regarde \`${ctx.prefix}youtube list\`.`);
        c.yt.splice(n - 1, 1); community.save();
        return ctx.ok('Alerte YouTube retirée', `${y.name} n'est plus suivie.`);
      }
      if (a !== 'add' && a !== 'ajouter') return ctx.fail(usage);
      if (c.yt.length >= community.MAX_YT) return ctx.fail(`${community.MAX_YT} chaînes maximum.`);
      const ch = resolveChannel(ctx.guild, ctx.args[2], TEXT);
      if (!ctx.args[1] || !ch) return ctx.fail(usage);
      const role = ctx.args[3] ? resolveRole(ctx.guild, ctx.args[3]) : null;
      if (ctx.args[3] && !role) return ctx.fail('Rôle introuvable.');
      const found = await community.resolveYouTube(ctx.args[1]);
      if (!found) return ctx.fail('Chaîne introuvable. Donne le lien de la chaîne (youtube.com/@pseudo ou youtube.com/channel/UC…).');
      if (c.yt.some(y => y.ytId === found.ytId && y.channelId === ch.id)) return ctx.fail('Cette chaîne est déjà suivie dans ce salon.');
      c.yt.push({ ytId: found.ytId, name: found.name, channelId: ch.id, roleId: role?.id || null, last: found.last });
      community.save();
      return ctx.ok('Alerte YouTube', `Les nouvelles vidéos de **${found.name}** seront annoncées dans <#${ch.id}>${role ? ` avec un ping <@&${role.id}>` : ''}.`);
    }
  },
  {
    name: 'bumprappel', description: 'Rappeler de faire /bump Disboard toutes les 2 heures', category: 'community', perms: [P.ManageGuild], usage: '<#salon|off> [@rôle]',
    execute: async ctx => {
      if (!manage(ctx)) return deny(ctx);
      const b = community.cfg(ctx.guild.id).bump;
      const a = String(ctx.args[0] || '').toLowerCase();
      if (!a) return ctx.note('Rappel de bump', `**Salon :** ${b.channelId ? `<#${b.channelId}>` : 'aucun (coupé)'}\n**Rôle pingé :** ${b.roleId ? `<@&${b.roleId}>` : 'aucun'}${b.nextAt > Date.now() ? `\n**Prochain bump :** ${ts(b.nextAt)}` : ''}\n\n-# \`${ctx.prefix}bumprappel #salon [@rôle]\` · \`off\`. Le rappel part 2 h après chaque \`/bump\` réussi.`);
      if (a === 'off') { b.channelId = null; community.save(); return ctx.ok('Rappel de bump', 'Le rappel de bump est coupé.'); }
      const ch = resolveChannel(ctx.guild, ctx.args[0], TEXT);
      if (!ch) return ctx.fail(`Utilisation : \`${ctx.prefix}bumprappel #salon [@rôle]\``);
      const role = ctx.args[1] ? resolveRole(ctx.guild, ctx.args[1]) : null;
      if (ctx.args[1] && !role) return ctx.fail('Rôle introuvable.');
      b.channelId = ch.id; b.roleId = role?.id || null; community.save();
      return ctx.ok('Rappel de bump', `Après chaque \`/bump\` Disboard, je rappellerai dans <#${ch.id}> 2 h plus tard${role ? ` en pingant <@&${role.id}>` : ''}.`);
    }
  },
];
