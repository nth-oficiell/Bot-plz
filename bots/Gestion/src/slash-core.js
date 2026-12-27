const {
  SlashCommandBuilder, PermissionFlagsBits: P, InteractionContextType, MessageFlags,
  MediaGalleryBuilder, MediaGalleryItemBuilder
} = require('discord.js');
const botconfig = require('./botconfig');
const owners = require('./owners');
const buyers = require('./buyers');
const store = require('./store');
const { td, cut, sep, V2, ContainerBuilder } = require('./ui');

const COLORS = { blue: 0x5865F2, green: 0x57F287, red: 0xED4245, yellow: 0xFEE75C, gray: 0x99AAB5 };

function payload({ title, body, color = COLORS.blue, footer, image, rows = [], ephemeral = false } = {}) {
  const c = new ContainerBuilder();
  if (title) c.addTextDisplayComponents(td(`## ${require('./icons')(title)}`));
  if (title && (body || image || rows.length)) c.addSeparatorComponents(sep());
  if (body) c.addTextDisplayComponents(td(cut(body, 3900 - String(title || '').length - String(footer || '').length)));
  if (image) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
  for (const r of rows) c.addActionRowComponents(r);
  if (footer) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(`-# ${footer}`));
  }
  return { components: [c], flags: V2 | (ephemeral ? MessageFlags.Ephemeral : 0) };
}

async function respond(i, opts) {
  const p = payload(opts);
  if (i.deferred) return i.editReply(p);
  if (i.replied) return i.followUp(p);
  return i.reply(p);
}

const ok = (i, title, body, opts = {}) => respond(i, { title, body, color: COLORS.green, ephemeral: true, ...opts });
const fail = (i, message, title = 'Erreur') => respond(i, { title, body: message, color: COLORS.red, ephemeral: true });
const note = (i, title, body, opts = {}) => respond(i, { title, body, color: COLORS.blue, ephemeral: true, ...opts });

function friendlyError(e) {
  const code = e?.code;
  if (code === 50013) return "Il me manque une permission pour faire cette action (ou mon rôle est trop bas).";
  if (code === 50035) return "Les paramètres envoyés sont invalides.";
  if (code === 10007) return "Membre introuvable sur ce serveur.";
  if (code === 10003) return "Salon introuvable.";
  if (code === 10011) return "Rôle introuvable.";
  if (code === 10013) return "Utilisateur introuvable.";
  if (code === 50001) return "Je n'ai pas accès à cette ressource.";
  return e?.message || 'Une erreur est survenue.';
}

const isBotOwner = user => owners.isOwner(user?.id);
const isBotBuyer = user => buyers.isBuyer(user?.id);

function hasPerm(member, user, perms = []) {
  if (isBotOwner(user) || isBotBuyer(user) || require('./permctx').isBypass()) return true;
  if (!member) return false;
  if (member.permissions.has(P.Administrator)) return true;
  return perms.every(p => member.permissions.has(p));
}

// Rôle au-dessus ou égal à celui de l'auteur : le donner contournerait la hiérarchie du serveur
const roleAbove = (i, role) => !isBotOwner(i.user) && !isBotBuyer(i.user) && i.user.id !== i.guild.ownerId
  && role.position >= (i.member?.roles?.highest?.position ?? 0);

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
    const u = new URL(String(str || '').trim());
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

async function requireTarget(i, user, { hierarchy = true } = {}) {
  if (!user) throw new Error('Membre introuvable.');
  if (user.id === i.user.id) throw new Error("Tu ne peux pas t'appliquer cette action à toi-même.");
  if (user.id === i.client.user.id) throw new Error('Impossible de cibler le bot.');
  if (user.id === i.guild.ownerId) throw new Error('Impossible de cibler le propriétaire du serveur.');
  const member = await i.guild.members.fetch(user.id).catch(() => null);
  if (!member) throw new Error("Ce membre n'est pas sur le serveur.");
  if (hierarchy) {
    const me = i.guild.members.me;
    if (member.roles.highest.position >= me.roles.highest.position) {
      throw new Error('Ce membre a un rôle supérieur ou égal au bot : je ne peux pas agir sur lui.');
    }
  }
  return member;
}

function build(def) {
  const builder = new SlashCommandBuilder().setName(def.name).setDescription(String(def.description).slice(0, 100));
  if (typeof def.options === 'function') def.options(builder);
  if (def.perms) builder.setDefaultMemberPermissions(def.perms);
  builder.setContexts(InteractionContextType.Guild);
  const command = {
    data: builder,
    async execute(i, client, sub) {
      try { require('./cmdstats').count(i.guildId, def.name); } catch {}
      try {
        if (!i.viaPrefix && i.guild && i.member) {
          const permissions = require('./permissions');
          const verdict = permissions.check({ guild: i.guild, member: i.member, user: i.user, channel: i.channel }, def.name);
          if (!verdict.ok) return await permissions.denySlash(i, verdict, def.name);
          if (verdict.bypass) return await require('./permctx').run(() => def.execute(i, client, sub));
        }
        return await def.execute(i, client, sub);
      } catch (e) {
        console.error(`[commande /${def.name}]`, e);
        try { await fail(i, friendlyError(e)); } catch (e2) { console.error(`[commande /${def.name}]`, e2); }
      }
    }
  };
  if (typeof def.autocomplete === 'function') command.autocomplete = def.autocomplete;
  return command;
}

module.exports = {
  P, COLORS, botconfig, store, td, sep, V2, ContainerBuilder,
  payload, respond, ok, fail, note, friendlyError,
  isBotOwner, isBotBuyer, hasPerm, hasModAccess, roleAbove,
  parseDuration, fmtDuration, parseHex, validUrl, parseDateInput,
  requireTarget, build
};
