const crypto = require('crypto');
const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const {
  COLORS, payload, resolveRole, resolveChannel, parseDuration, fmtDuration, parseHex, parseDateInput, UserError
} = require('../core');
const afk = require('../afk');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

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
    execute: ctx => {
      const rawDuration = ctx.args[0];
      const text = ctx.args.slice(1).join(' ').trim();
      if (!rawDuration || !text) return ctx.fail(`Utilisation : \`${ctx.prefix}remind 10m <texte>\``);
      const ms = parseDuration(rawDuration);
      if (!ms || ms < 1000) return ctx.fail('Durée invalide. Exemples : `10m`, `2h`, `1j`.');
      if (ms > 7 * 24 * 60 * 60 * 1000) return ctx.fail("La durée maximale d'un rappel est de 7 jours.");
      const authorId = ctx.author.id;
      const channel = ctx.channel;
      const timer = setTimeout(async () => {
        const reminder = payload({ title: 'Rappel', body: `${text.slice(0, 500)}`, color: COLORS.blue, footer: 'Rappel programmé' });
        try {
          const user = await ctx.client.users.fetch(authorId);
          await user.send(reminder);
        } catch {
          await channel.send({ ...payload({ title: 'Rappel', body: `<@${authorId}> ${text.slice(0, 500)}`, color: COLORS.blue }), allowedMentions: { users: [authorId] } }).catch(() => {});
        }
      }, ms);
      if (typeof timer.unref === 'function') timer.unref();
      return ctx.ok('Rappel programmé', `Je te rappellerai dans \`${fmtDuration(ms)}\`.\n**Texte :** ${text.slice(0, 500)}`);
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
  }
];
