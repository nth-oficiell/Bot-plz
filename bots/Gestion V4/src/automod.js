const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const logs = require('./logs');

const KEY = 'automod';
const THRESHOLD_DEFAULTS = { spamCount: 6, spamWindowMs: 5000, capsMin: 8, capsPercent: 70, mentionUsers: 5, mentionRoles: 3 };
const DEFAULTS = {
  antilink: false, antiinvite: false, antispam: false, anticaps: false, antimention: false,
  badwords: [], thresholds: { ...THRESHOLD_DEFAULTS }, exemptRoles: [], exemptChannels: []
};
const LINKS = /(https?:\/\/|www\.)\S+/i;
const INVITES = /(discord\.(gg|com\/invite|me)\/|discordapp\.com\/invite\/)\S+/i;
const hits = new Map();
const regexCache = new Map();

function normalize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    ...DEFAULTS,
    ...s,
    badwords: Array.isArray(s.badwords) ? s.badwords : [],
    exemptRoles: Array.isArray(s.exemptRoles) ? s.exemptRoles : [],
    exemptChannels: Array.isArray(s.exemptChannels) ? s.exemptChannels : [],
    thresholds: { ...THRESHOLD_DEFAULTS, ...(s.thresholds || {}) }
  };
}

function settings(guildId) {
  return normalize(store.get(guildId, KEY, DEFAULTS));
}

function peek(guildId) {
  const s = store.peek(guildId, KEY);
  return s ? normalize(s) : null;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function badwordRegex(words) {
  const key = words.join('\u0000');
  if (regexCache.has(key)) return regexCache.get(key);
  const re = new RegExp(`(^|[^a-z0-9])(?:${words.map(escapeRegex).join('|')})([^a-z0-9]|$)`, 'i');
  if (regexCache.size > 200) regexCache.clear();
  regexCache.set(key, re);
  return re;
}

function isExempt(message, s) {
  if (message.author.id === message.guild.ownerId) return true;
  if (s.exemptChannels?.includes(message.channelId)) return true;
  const member = message.member;
  if (!member) return false;
  if (member.permissions?.has(P.Administrator) || member.permissions?.has(P.ManageMessages)) return true;
  if (s.exemptRoles?.some(id => member.roles?.cache?.has(id))) return true;
  return false;
}

async function punish(message, reason) {
  const snippet = (message.content || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  await message.delete().catch(() => {});
  await logs.sendLog(
    message.guild,
    'Automod',
    `**Membre :** <@${message.author.id}> (\`${message.author.tag}\`)\n**Salon :** <#${message.channelId}>\n**Raison :** ${reason}\n**Message :** ${snippet || '*Aucun texte*'}`,
    logs.COLORS.yellow,
    'moderation'
  );
}

async function onMessage(message, edited = false) {
  if (!message.guild || message.author?.bot || !message.author) return false;
  // Lecture directe sans copie : evite un structuredClone complet a chaque message.
  const s = store.peek(message.guild.id, KEY);
  if (!s || isExempt(message, s)) return false;
  const content = message.content || '';
  const th = s.thresholds || THRESHOLD_DEFAULTS;
  if (!content && message.mentions.users.size < th.mentionUsers) return false;

  if (s.antiinvite && INVITES.test(content)) {
    await punish(message, 'Invitation Discord interdite');
    return true;
  }
  if (s.antilink && LINKS.test(content)) {
    await punish(message, 'Lien interdit');
    return true;
  }
  if (s.antimention && (message.mentions.users.size >= th.mentionUsers || message.mentions.roles.size >= th.mentionRoles)) {
    await punish(message, 'Trop de mentions');
    return true;
  }
  if (s.anticaps) {
    const letters = content.replace(/[^a-zA-ZÀ-ÿ]/g, '');
    if (letters.length >= th.capsMin) {
      const upper = letters.replace(/[^A-ZÀ-Þ]/g, '').length;
      if ((upper / letters.length) * 100 >= th.capsPercent) {
        await punish(message, 'Trop de majuscules');
        return true;
      }
    }
  }
  if (Array.isArray(s.badwords) && s.badwords.length) {
    const lower = content.toLowerCase();
    const m = badwordRegex(s.badwords).exec(lower);
    if (m) {
      await punish(message, `Mot interdit (\`${s.badwords.find(w => m[0].includes(String(w).toLowerCase())) || 'filtre'}\`)`);
      return true;
    }
  }
  if (s.antispam && !edited) {
    const now = Date.now();
    const key = `${message.guild.id}:${message.author.id}`;
    const times = (hits.get(key) || []).filter(t => now - t < th.spamWindowMs);
    times.push(now);
    hits.set(key, times);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < th.spamWindowMs)) hits.delete(k);
    if (times.length >= th.spamCount) {
      hits.delete(key);
      await punish(message, 'Spam détecté');
      return true;
    }
  }
  return false;
}

// Message modifié : même contrôle qu'à l'envoi, sinon il suffisait d'écrire un mot puis d'y ajouter un lien.
async function onEdit(before, message) {
  // Sans date de modification, Discord vient seulement d'ajouter l'aperçu d'un lien.
  if (!message?.guild || !message.editedTimestamp || message.author?.bot || before?.content === message.content) return false;
  if (message.partial) await message.fetch().catch(() => null);
  if (!message.author) return false;
  // Sans le membre, on ne sait pas s'il fait partie du staff : on ne touche à rien.
  if (!message.member && !await message.guild.members.fetch(message.author.id).catch(() => null)) return false;
  return onMessage(message, true);
}

module.exports = { KEY, DEFAULTS, THRESHOLD_DEFAULTS, normalize, settings, peek, onMessage, onEdit };
