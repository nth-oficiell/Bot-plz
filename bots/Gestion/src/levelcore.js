// Petit socle pour les commandes « niveaux » et « warnsanction » du Gestion classique :
// même interface que le contexte de Gestion V4 (ctx.ok / ctx.note / ctx.fail / ctx.args…),
// avec le style de messages du Gestion classique.
const { P, COLORS, payload, hasPerm, friendlyError } = require('./slash-core');

class UserError extends Error {}

function parseId(arg) {
  if (!arg) return null;
  const s = String(arg).trim().replace(/^<@&|^<@!?|^<#|>$/g, '');
  return /^\d{17,20}$/.test(s) ? s : null;
}

function resolveRole(guild, arg) {
  if (!arg) return null;
  const id = parseId(arg);
  if (id) return guild.roles.cache.get(id) || null;
  const q = String(arg).trim().replace(/^@/, '').toLowerCase();
  if (!q) return null;
  return guild.roles.cache.find(r => r.name.toLowerCase() === q) || guild.roles.cache.find(r => r.name.toLowerCase().includes(q)) || null;
}

function resolveChannel(guild, arg, types = null) {
  if (!arg) return null;
  const id = parseId(arg);
  let ch = null;
  if (id) ch = guild.channels.cache.get(id) || null;
  else {
    const q = String(arg).trim().replace(/^#/, '').toLowerCase();
    ch = guild.channels.cache.find(c => c.name.toLowerCase() === q) || null;
  }
  if (ch && types && !types.includes(ch.type)) return null;
  return ch;
}

function makeContext(message, prefix, args) {
  const ch = message.channel;
  const fix = t => (typeof t === 'string' && prefix !== '+' ? t.replace(/`\+(?=[a-z])/gi, () => '`' + prefix) : t);
  const ctx = {
    message, client: message.client, guild: message.guild, channel: ch, member: message.member,
    author: message.author, user: message.author, prefix, args,
    send(opts) {
      return ch.send({ ...payload({ ...opts, title: fix(opts.title), body: fix(opts.body) }), allowedMentions: { parse: [] } }).catch(e => { console.error('[gestion]', e); return null; });
    },
    ok: (title, body, opts = {}) => ctx.send({ title, body, color: COLORS.green, ...opts }),
    note: (title, body, opts = {}) => ctx.send({ title, body, color: COLORS.blue, ...opts }),
    fail: (text, title = 'Erreur') => ctx.send({ title, body: text, color: COLORS.red }),
    can: (perms = []) => hasPerm(message.member, message.author, perms),
  };
  return ctx;
}

module.exports = { P, COLORS, payload, friendlyError, UserError, parseId, resolveRole, resolveChannel, makeContext };
