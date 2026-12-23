const crypto = require('crypto');
const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const {
  COLORS, payload, resolveRole, resolveChannel, parseId, parseDuration, fmtDuration, parseHex, parseDateInput, UserError
} = require('../core');
const afk = require('../afk');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
const EMOJI = /<(a?):(\w{2,32}):(\d{17,20})>/g;
const emojiName = (n) => String(n || '').replace(/\W/g, '_').slice(0, 32).padEnd(2, '_');

function evaluateExpression(raw) {
  const s = String(raw || '').replace(/\s+/g, '').replace(/,/g, '.');
  if (!s || s.length > 100 || !/^[0-9+\-*/%^().]+$/.test(s)) throw new Error('Expression invalide (nombres, + - * / % ^ et parenthèses uniquement).');
  let pos = 0;
  const peek = () => s[pos];
  const parseExpr = () => {
    let v = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = s[pos++];
      const r = parseTerm();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const parseTerm = () => {
    let v = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = s[pos++];
      const r = parsePower();
      if ((op === '/' || op === '%') && r === 0) throw new Error('Division par zéro impossible.');
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
    return v;
  };
  const parsePower = () => {
    let v = parseUnary();
    if (peek() === '^') { pos++; v = Math.pow(v, parsePower()); }
    return v;
  };
  const parseUnary = () => {
    if (peek() === '+') { pos++; return parseUnary(); }
    if (peek() === '-') { pos++; return -parseUnary(); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      if (peek() !== ')') throw new Error('Parenthèses invalides.');
      pos++;
      return v;
    }
    const m = /^\d+(\.\d+)?/.exec(s.slice(pos));
    if (!m) throw new Error('Expression invalide.');
    pos += m[0].length;
    return Number(m[0]);
  };
  const result = parseExpr();
  if (pos !== s.length) throw new Error('Expression invalide.');
  if (!Number.isFinite(result)) throw new Error('Résultat invalide.');
  return result;
}

const reminders = require('../reminders');

module.exports = [
  {
    name: 'calc', description: 'Calculer une expression mathématique', category: 'utility', usage: '<expression>',
    execute: ctx => {
      const raw = ctx.args.join(' ');
      if (!raw) return ctx.fail(`Utilisation : \`${ctx.prefix}calc (2+3)*4\``);
      try {
        const result = evaluateExpression(raw);
        const display = Number.isInteger(result) ? String(result) : String(Number(result.toFixed(10)));
        return ctx.note('Calculatrice', `**Expression :** \`${raw}\`\n**Résultat :** \`${display}\``);
      } catch (e) { return ctx.fail(e.message); }
    }
  },
  {
    name: 'timestamp', description: 'Convertir une date en timestamp Discord', category: 'utility', usage: '<date> [format]',
    execute: ctx => {
      const raw = ctx.args.join(' ');
      if (!raw) return ctx.fail(`Utilisation : \`${ctx.prefix}timestamp 31/12/2026 18:00 [F|D|t|d|f|R]\``);
      const fm = raw.match(/\s+([FfDdTtRr])$/);
      const fmt = fm ? fm[1] : 'F';
      const dateStr = fm ? raw.slice(0, -2) : raw;
      const d = parseDateInput(dateStr);
      if (!d || Number.isNaN(d.getTime())) return ctx.fail('Date invalide. Exemples : `31/12/2026 18:00` ou `2026-12-31T18:00`.');
      const sec = Math.floor(d.getTime() / 1000);
      return ctx.note('Timestamp Discord', `**Code :** \`<t:${sec}:${fmt}>\`\n**Aperçu :** <t:${sec}:${fmt}>\n**Date :** ${d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`);
    }
  },
  {
    name: 'remind', description: 'Recevoir un rappel dans un délai donné', category: 'utility', usage: '<durée> <texte>',
    execute: async ctx => {
      const rawDuration = ctx.args[0];
      const text = ctx.args.slice(1).join(' ').trim();
      if (!rawDuration || !text) return ctx.fail(`Utilisation : \`${ctx.prefix}remind 10m <texte>\``);
      const ms = parseDuration(rawDuration);
      if (!ms || ms < 1000) return ctx.fail('Durée invalide. Exemples : `10m`, `2h`, `1j`.');
      if (ms > reminders.MAX_MS) return ctx.fail("La durée maximale d'un rappel est de 30 jours.");
      const res = reminders.add({ userId: ctx.author.id, guildId: ctx.guild?.id, channelId: ctx.channel.id, text, ms });
      if (res.error) return ctx.fail(res.error);
      reminders.start(ctx.client);
      return ctx.ok('Rappel programmé', `Je te rappellerai <t:${Math.floor(res.reminder.at / 1000)}:R> (\`${fmtDuration(ms)}\`).\n**Texte :** ${text.slice(0, 500)}\n-# \`${ctx.prefix}reminders\` pour voir ou supprimer tes rappels.`);
    }
  },
  {
    name: 'reminders', description: 'Voir ou supprimer tes rappels en attente', category: 'utility', usage: '[del <numéro>]',
    execute: async ctx => {
      const sub = (ctx.args[0] || '').toLowerCase();
      if (sub === 'del' || sub === 'remove' || sub === 'delete') {
        const r = reminders.remove(ctx.author.id, Number(ctx.args[1]));
        if (!r) return ctx.fail(`Numéro invalide. Regarde la liste avec \`${ctx.prefix}reminders\`.`);
        return ctx.ok('Rappel supprimé', `**Texte :** ${r.text.slice(0, 300)}`);
      }
      const mine = reminders.ofUser(ctx.author.id);
      if (!mine.length) return ctx.note('Tes rappels', `*Aucun rappel en attente.* Crée-en un avec \`${ctx.prefix}remind 10m <texte>\`.`);
      return ctx.note(`Tes rappels (${mine.length})`, `${mine.map((r, n) => `**${n + 1}.** <t:${Math.floor(r.at / 1000)}:R> · ${r.text.slice(0, 120)}`).join('\n').slice(0, 3700)}\n\n-# \`${ctx.prefix}reminders del <numéro>\` pour en supprimer un.`);
    }
  },
  {
    name: 'choose', description: 'Choisir une option au hasard parmi plusieurs', category: 'utility', usage: '<option1 | option2 | ...>',
    execute: ctx => {
      const options = ctx.args.join(' ').split('|').map(s => s.trim()).filter(Boolean);
      if (options.length < 2) return ctx.fail(`Utilisation : \`${ctx.prefix}choose option1 | option2 | option3\``);
      const pick = options[crypto.randomInt(0, options.length)];
      return ctx.note('Choix aléatoire', `**Options :** ${options.join(' · ').slice(0, 1500)}\n**Résultat :** **${pick}**`);
    }
  },
  {
    name: 'afk', description: 'Se mettre en mode AFK', category: 'utility', usage: '[raison]',
    execute: ctx => {
      const reason = ctx.args.join(' ').trim() || 'AFK';
      afk.set(ctx.guild.id, ctx.author.id, reason);
      return ctx.ok('Mode AFK activé', `Tu es maintenant AFK : **${reason.slice(0, 200)}**\nJe préviendrai les membres qui te mentionnent, et ton AFK s'enlèvera quand tu écriras.`);
    }
  },
  {
    name: 'password', description: 'Générer un mot de passe aléatoire', category: 'utility', usage: '[longueur 8-64]',
    execute: ctx => {
      const len = Number(ctx.args[0]) || 16;
      if (!Number.isInteger(len) || len < 8 || len > 64) return ctx.fail('La longueur doit être entre 8 et 64 (16 par défaut).');
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%?*-_';
      let out = '';
      for (let n = 0; n < len; n++) out += chars[crypto.randomInt(0, chars.length)];
      return ctx.note('Mot de passe généré', `\`\`\`${out}\`\`\`\n-# Supprime ce message après l'avoir copié.`);
    }
  },
  {
    name: 'firstmessage', description: 'Afficher le premier message d\'un salon', category: 'utility', usage: '[#salon]',
    execute: async ctx => {
      const id = parseId(ctx.args[0]) || ctx.channel.id;
      const target = ctx.guild.channels.cache.get(id);
      if (!target?.isTextBased?.() || typeof target.messages?.fetch !== 'function') return ctx.fail('Salon introuvable.');
      if (!target.permissionsFor(ctx.member)?.has([P.ViewChannel, P.ReadMessageHistory])) return ctx.fail('Salon introuvable ou inaccessible.');
      const first = (await target.messages.fetch({ after: '0', limit: 1 }).catch(() => null))?.first?.();
      if (!first) return ctx.fail('Aucun message dans ce salon.');
      return ctx.note('Premier message', `**Salon :** <#${id}>\n**Auteur :** <@${first.author.id}>\n**Date :** <t:${Math.floor(first.createdTimestamp / 1000)}:f>\n${first.url || ''}`.trim());
    }
  },
  {
    name: 'clearafk', description: 'Retirer le statut AFK d\'un membre ou régler la suppression automatique', category: 'utility', perms: [P.ManageMessages], mod: true, usage: '<@membre>|auto <on|off>',
    execute: ctx => {
      if (!ctx.can([P.ManageMessages], { mod: true })) return deny(ctx);
      if (String(ctx.args[0] || '').toLowerCase() === 'auto') {
        const value = String(ctx.args[1] || '').toLowerCase();
        if (!['on', 'off'].includes(value)) return ctx.fail(`Utilisation : \`${ctx.prefix}clearafk auto <on|off>\``);
        afk.setAuto(ctx.guild.id, value === 'on');
        return ctx.ok('AFK automatique', `Suppression automatique de l'AFK ${value === 'on' ? 'activée' : 'désactivée'}.`);
      }
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail(`Utilisation : \`${ctx.prefix}clearafk <@membre>\` ou \`${ctx.prefix}clearafk auto <on|off>\``);
      if (!afk.remove(ctx.guild.id, id)) return ctx.fail("Cette personne n'est pas AFK.");
      return ctx.ok('AFK retiré', `Le statut AFK de <@${id}> a été retiré.`);
    }
  },
  {
    name: 'clearemojis', description: 'Supprimer tous les émojis du serveur', category: 'utility', perms: [P.Administrator], usage: '<confirmer>',
    execute: async ctx => {
      if (!ctx.can([P.Administrator])) return deny(ctx);
      const emojis = await ctx.guild.emojis.fetch().catch(() => null);
      if (!emojis) return ctx.fail('Impossible de récupérer les émojis du serveur.');
      if (!emojis.size) return ctx.note('Émojis', 'Aucun émoji sur le serveur.');
      if (String(ctx.args[0] || '').toLowerCase() !== 'confirmer') {
        return ctx.fail(`Cette action supprime définitivement les **${emojis.size}** émojis du serveur. Utilise \`${ctx.prefix}clearemojis confirmer\` pour confirmer.`, 'Confirmation requise');
      }
      const total = emojis.size;
      let n = 0;
      for (const e of [...emojis.values()]) await e.delete(`+clearemojis par ${ctx.author.tag}`).then(() => n++).catch(() => {});
      return ctx.ok('Émojis supprimés', `**${n}/${total}** émoji(s) supprimé(s).`);
    }
  },
  {
    name: 'create', description: 'Créer des émojis depuis des émojis, images ou liens', category: 'utility', perms: [P.ManageGuildExpressions], usage: '<émojis|image|lien> [nom]',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuildExpressions])) return deny(ctx);
      const raw = ctx.args.join(' ');
      const found = [...raw.matchAll(EMOJI)].map(m => ({ name: m[2], url: `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'png'}` }));
      const custom = ctx.args.filter(a => !/^<a?:/.test(a) && !/^https?:/i.test(a)).join('_');
      for (const a of ctx.message.attachments.values()) found.push({ name: a.name.replace(/\.\w+$/, ''), url: a.url });
      for (const a of ctx.args) if (/^https?:\/\//i.test(a)) found.push({ name: 'emoji', url: a });
      if (!found.length) return ctx.fail(`Utilisation : \`${ctx.prefix}create <émojis ou image> [nom]\``);
      const list = found.slice(0, 20);
      const done = [];
      let failed = 0;
      for (let n = 0; n < list.length; n++) {
        const name = custom ? `${custom}${list.length > 1 ? n + 1 : ''}` : list[n].name;
        try {
          done.push(await ctx.guild.emojis.create({ attachment: list[n].url, name: emojiName(name), reason: `+create par ${ctx.author.tag}` }));
        } catch { failed++; }
      }
      if (!done.length) return ctx.fail('Aucun émoji créé (limite du serveur, image trop lourde ou permission manquante).');
      return ctx.ok('Émojis créés', `${done.length} émoji(s) créé(s) : ${done.join(' ')}${failed ? `\n${failed} échec(s).` : ''}`);
    }
  },
  {
    name: 'delete', description: 'Supprimer des émojis du serveur', category: 'utility', perms: [P.ManageGuildExpressions], usage: '<émojis>',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuildExpressions])) return deny(ctx);
      const emojis = await ctx.guild.emojis.fetch().catch(() => null);
      if (!emojis) return ctx.fail('Impossible de récupérer les émojis du serveur.');
      const ids = [...new Set((ctx.args.join(' ').match(/\d{17,20}/g) || []))].filter(id => emojis.has(id));
      if (!ids.length) return ctx.fail(`Utilisation : \`${ctx.prefix}delete <émojis>\` (émojis de ce serveur)`);
      let n = 0;
      for (const id of ids.slice(0, 20)) await emojis.get(id).delete(`+delete par ${ctx.author.tag}`).then(() => n++).catch(() => {});
      if (!n) return ctx.fail("Aucun émoji n'a pu être supprimé.");
      return ctx.ok('Émojis supprimés', `${n} émoji(s) supprimé(s).`);
    }
  },
  {
    name: 'emojirename', description: 'Renommer un émoji du serveur', category: 'utility', perms: [P.ManageGuildExpressions], usage: '<emoji> <nom>',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuildExpressions])) return deny(ctx);
      const id = (ctx.args[0] || '').match(/\d{17,20}/)?.[0];
      const emojis = await ctx.guild.emojis.fetch().catch(() => null);
      const emoji = id && emojis?.get(id);
      if (!emoji || !ctx.args[1]) return ctx.fail(`Utilisation : \`${ctx.prefix}emojirename <emoji> <nom>\``);
      const updated = await emoji.edit({ name: emojiName(ctx.args[1]) });
      return ctx.ok('Émoji renommé', `${updated} \`${updated.name}\``);
    }
  },
  {
    name: 'editsticker', description: 'Modifier ou supprimer un sticker du serveur (en réponse à un sticker)', category: 'utility', perms: [P.ManageGuildExpressions], usage: '<name|description|tag|del> [valeur]',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuildExpressions])) return deny(ctx);
      const usage = `Utilisation (en réponse à un sticker) : \`${ctx.prefix}editsticker <name/description/tag/del> <valeur/clear>\``;
      const ref = ctx.message.reference ? await ctx.message.fetchReference().catch(() => null) : null;
      const found = ctx.message.stickers?.first?.() || ref?.stickers?.first?.();
      const action = String(ctx.args[0] || '').toLowerCase();
      const value = ctx.args.slice(1).join(' ');
      if (!found || !['name', 'description', 'tag', 'del'].includes(action)) return ctx.fail(usage);
      const sticker = await ctx.guild.stickers.fetch(found.id).catch(() => null);
      if (!sticker) return ctx.fail("Ce sticker n'appartient pas à ce serveur.");
      if (action === 'del') {
        await sticker.delete(`+editsticker par ${ctx.author.tag}`).catch(() => {});
        return ctx.ok('Sticker supprimé', 'Le sticker a été supprimé.');
      }
      if (!value) return ctx.fail(usage);
      if (value.toLowerCase() === 'clear') {
        if (action !== 'description') return ctx.fail('Seule la description peut être vidée.');
        await sticker.edit({ description: '' });
      } else {
        await sticker.edit(action === 'tag' ? { tags: value } : { [action]: value });
      }
      return ctx.ok('Sticker modifié', 'Le sticker a été mis à jour.');
    }
  }
];
