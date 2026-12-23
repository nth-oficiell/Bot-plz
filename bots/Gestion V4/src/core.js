const {
  PermissionFlagsBits: P, MessageFlags, MediaGalleryBuilder, MediaGalleryItemBuilder, ContainerBuilder,
  SectionBuilder, ThumbnailBuilder
} = require('discord.js');
const botconfig = require('./botconfig');
const store = require('./store');
const settings = require('./settings');
const permctx = require('./permctx');
const { td, sep, V2, GRAY } = require('./ui');

const BRAND = '© Glow Bots';
const onOff = value => (value ? 'Activé' : 'Désactivé');
// Couleur de la barre du container : violet de la marque par défaut,
// vert quand une action a réussi, rouge pour une erreur, jaune pour un avertissement.
const COLORS = { blue: GRAY, gray: GRAY, dark: GRAY, light: GRAY, green: 0x57F287, red: 0xED4245, yellow: 0xFEE75C };
const NO_MENTIONS = { parse: [] };

const validThumb = url => typeof url === 'string' && /^https?:\/\//.test(url);

function payload({ title, body, color = COLORS.gray, footer, image, thumbnail, rows = [], ephemeral = false } = {}) {
  const c = new ContainerBuilder().setAccentColor(0x6366F1);
  if (color !== null && color !== undefined) c.setAccentColor(color);
  if (validThumb(thumbnail) && (title || body)) {
    // Titre à gauche et image (avatar, icône) en vignette à droite, puis le texte en dessous.
    const s = new SectionBuilder().setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnail));
    s.addTextDisplayComponents(td(title ? `## ${title}` : String(body)));
    c.addSectionComponents(s);
    if (title && body) {
      c.addSeparatorComponents(sep());
      c.addTextDisplayComponents(td(String(body)));
    }
  } else {
    if (title) c.addTextDisplayComponents(td(`## ${title}`));
    if (title && (body || image || rows.length)) c.addSeparatorComponents(sep());
    if (body) c.addTextDisplayComponents(td(String(body)));
  }
  if (image) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
  for (const r of rows) c.addActionRowComponents(r);
  const foot = footer === undefined ? BRAND : footer;
  if (foot) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(`-# ${foot}`));
  }
  return { components: [c], flags: V2 | (ephemeral ? MessageFlags.Ephemeral : 0), allowedMentions: NO_MENTIONS };
}

function friendlyError(e) {
  const code = e?.code;
  if (code === 50013) return "Il me manque une permission pour faire cette action (ou mon rôle est trop bas).";
  if (code === 50035) return 'Les paramètres envoyés sont invalides.';
  if (code === 10007) return 'Membre introuvable sur ce serveur.';
  if (code === 10003) return 'Salon introuvable.';
  if (code === 10011) return 'Rôle introuvable.';
  if (code === 10013) return 'Utilisateur introuvable.';
  if (code === 50001) return "Je n'ai pas accès à cette ressource.";
  return e?.message || 'Une erreur est survenue.';
}

class UserError extends Error {}

function hasPerm(member, user, perms = []) {
  if (permctx.isBypass()) return true;
  if (!member) return false;
  if (member.permissions?.has(P.Administrator)) return true;
  return perms.every(p => member.permissions.has(p));
}

function hasModAccess(member, user, guildId, perms = [P.ModerateMembers]) {
  if (hasPerm(member, user, perms)) return true;
  if (!member) return false;
  const cfg = store.peek(guildId, 'modroles');
  return !!cfg?.roles?.some(id => member.roles?.cache?.has(id));
}

function parseDuration(input) {
  if (typeof input !== 'string') return null;
  const m = input.trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|seconde|secondes|m|min|mins|minute|minutes|h|heure|heures|j|jour|jours|d|day|days)$/);
  if (!m) return null;
  const mult = {
    s: 1000, sec: 1000, secs: 1000, seconde: 1000, secondes: 1000,
    m: 60000, min: 60000, mins: 60000, minute: 60000, minutes: 60000,
    h: 3600000, heure: 3600000, heures: 3600000,
    j: 86400000, jour: 86400000, jours: 86400000, d: 86400000, day: 86400000, days: 86400000
  };
  return Math.round(Number(m[1]) * mult[m[2]]);
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [];
  if (d) parts.push(`${d}j`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (s && !d) parts.push(`${s}s`);
  return parts.join(' ') || '0s';
}

function parseHex(str) {
  const m = String(str || '').trim().replace(/^#|^0x/i, '');
  return /^[0-9a-f]{6}$/i.test(m) ? parseInt(m, 16) : null;
}

function validUrl(str) {
  try {
    let s = String(str || '').trim();
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    const u = new URL(s);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

function parseDateInput(input) {
  const s = String(input || '').trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0));
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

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

async function resolveUser(client, arg) {
  const id = parseId(arg);
  if (!id) throw new UserError("Membre introuvable. Utilise une mention ou un identifiant.");
  return await client.users.fetch(id).catch(() => { throw new UserError('Utilisateur introuvable.'); });
}

async function resolveMember(ctx, arg, { hierarchy = true } = {}) {
  const guild = ctx.guild;
  const id = parseId(arg);
  let member = null;
  if (id) {
    member = guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null);
  } else {
    const q = String(arg || '').trim().toLowerCase();
    if (q.length >= 2) member = guild.members.cache.find(m => m.user.username.toLowerCase() === q || m.displayName.toLowerCase() === q)
      || guild.members.cache.find(m => m.user.username.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q)) || null;
    if (!member && q.length >= 2) {
      const res = await guild.members.fetch({ query: q, limit: 1 }).catch(() => null);
      if (res?.size) member = res.first();
    }
  }
  if (!member) throw new UserError("Ce membre n'est pas sur le serveur.");
  if (member.id === ctx.author.id) throw new UserError("Tu ne peux pas t'appliquer cette action à toi-même.");
  if (member.id === ctx.client.user.id) throw new UserError('Impossible de cibler le bot.');
  if (member.id === guild.ownerId && hierarchy) throw new UserError('Impossible de cibler le propriétaire du serveur.');
  if (hierarchy) {
    const me = guild.members.me;
    if (me && member.roles.highest.position >= me.roles.highest.position) {
      throw new UserError('Ce membre a un rôle supérieur ou égal au bot : je ne peux pas agir sur lui.');
    }
  }
  return member;
}

function makeContext(message, extra = {}) {
  const ch = message.channel;
  const ctx = {
    message,
    client: message.client,
    guild: message.guild,
    channel: ch,
    member: message.member,
    author: message.author,
    user: message.author,
    ...extra,
    async send(opts) {
      return ch.send(payload(opts)).catch(e => { console.error('[prefix send]', e); return null; });
    },
    ok(title, body, opts = {}) {
      return ctx.send({ title, body, color: COLORS.green, ...opts });
    },
    note(title, body, opts = {}) {
      return ctx.send({ title, body, color: COLORS.gray, ...opts });
    },
    fail(text, title = 'Erreur') {
      return ctx.send({ title, body: text, color: COLORS.red });
    },
    can(perms = [], { mod = false } = {}) {
      return mod ? hasModAccess(ctx.member, ctx.author, ctx.guild?.id, perms) : hasPerm(ctx.member, ctx.author, perms);
    }
  };
  return ctx;
}

module.exports = {
  P, COLORS, BRAND, NO_MENTIONS, onOff, botconfig, store, settings, td, sep, V2, ContainerBuilder,
  payload, friendlyError, UserError, hasPerm, hasModAccess,
  parseDuration, fmtDuration, parseHex, validUrl, parseDateInput, parseId,
  resolveRole, resolveChannel, resolveUser, resolveMember, makeContext
};
