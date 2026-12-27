// Système de niveaux (XP par message). Tout est réglé serveur par serveur :
// la config est dans la clé 'levels', les XP des membres dans la clé 'levelsdata'.
const store = require('./store');
const { payload, COLORS } = require('./levelcore');

const KEY = 'levels';
const DATA = 'levelsdata';
const DEFAULT_MESSAGE = 'Bravo {user}, tu passes au **niveau {level}** !';
const DEFAULTS = {
  enabled: false,
  xpMin: 15,
  xpMax: 25,
  cooldown: 60,              // secondes entre deux gains d'XP pour un même membre
  channelId: null,           // null = salon du message, 'off' = pas d'annonce
  message: DEFAULT_MESSAGE,
  rewards: [],               // [{ level, roleId }]
  stack: true,               // garder les anciens rôles de récompense
  noXpChannels: [],
  noXpRoles: [],
};
const LIMITS = { xpMin: [1, 500], xpMax: [1, 1000], cooldown: [0, 3600] };
const cooldowns = new Map(); // `${guild}:${user}` -> timestamp

function normalize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const out = { ...DEFAULTS, ...s };
  for (const k of ['rewards', 'noXpChannels', 'noXpRoles']) out[k] = Array.isArray(s[k]) ? s[k].slice() : [];
  out.rewards = out.rewards.filter(r => r && Number.isInteger(r.level) && r.roleId).sort((a, b) => a.level - b.level);
  return out;
}

const config = guildId => normalize(store.peek(guildId, KEY));

function setConfig(guildId, patch) {
  const next = normalize({ ...config(guildId), ...patch });
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) next[k] = Math.min(Math.max(Math.round(Number(next[k]) || 0), lo), hi);
  if (next.xpMax < next.xpMin) next.xpMax = next.xpMin;
  next.message = String(next.message || DEFAULT_MESSAGE).slice(0, 500);
  next.rewards = next.rewards.slice(0, 25);
  store.set(guildId, KEY, next);
  return next;
}

// XP pour passer du niveau n au niveau n+1.
const needFor = level => 5 * level * level + 50 * level + 100;
function levelFromXp(xp) {
  let level = 0;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= needFor(level)) { rest -= needFor(level); level++; }
  return { level, current: rest, needed: needFor(level) };
}
function totalForLevel(level) {
  let t = 0;
  for (let i = 0; i < level; i++) t += needFor(i);
  return t;
}

const allData = guildId => store.peek(guildId, DATA) || {};
function userData(guildId, userId) {
  const d = allData(guildId)[userId];
  return { xp: Math.max(0, Number(d?.xp) || 0), messages: Number(d?.messages) || 0 };
}

function writeUser(guildId, userId, entry) {
  const all = store.get(guildId, DATA, {});
  if (entry) all[userId] = entry; else delete all[userId];
  store.save();
}

function ranking(guildId) {
  return Object.entries(allData(guildId))
    .map(([id, d]) => ({ id, xp: Math.max(0, Number(d?.xp) || 0), messages: Number(d?.messages) || 0 }))
    .filter(e => e.xp > 0)
    .sort((a, b) => b.xp - a.xp);
}

function rankOf(guildId, userId) {
  const idx = ranking(guildId).findIndex(e => e.id === userId);
  return idx === -1 ? null : idx + 1;
}

async function applyRewards(member, level, cfg) {
  if (!member?.roles || !cfg.rewards.length) return [];
  const me = member.guild.members.me;
  const usable = r => {
    const role = member.guild.roles.cache.get(r.roleId);
    return role && !role.managed && (!me || role.position < me.roles.highest.position) ? role : null;
  };
  const earned = cfg.rewards.filter(r => r.level <= level);
  const keep = cfg.stack ? earned : earned.slice(-1);
  const given = [];
  for (const r of keep) {
    const role = usable(r);
    if (role && !member.roles.cache.has(role.id)) {
      if (await member.roles.add(role, `Récompense niveau ${r.level}`).then(() => true).catch(() => false)) given.push(role);
    }
  }
  if (!cfg.stack) {
    for (const r of cfg.rewards) {
      if (keep.includes(r)) continue;
      const role = usable(r);
      if (role && member.roles.cache.has(role.id)) await member.roles.remove(role, 'Récompense de niveau remplacée').catch(() => {});
    }
  }
  return given;
}

function fill(template, member, level) {
  return String(template || DEFAULT_MESSAGE)
    .replaceAll('{user}', `<@${member.id}>`)
    .replaceAll('{username}', member.user?.username || member.displayName || 'membre')
    .replaceAll('{level}', String(level))
    .replaceAll('{server}', member.guild?.name || 'le serveur');
}

async function announce(message, member, level, cfg, roles) {
  if (cfg.channelId === 'off') return;
  const ch = cfg.channelId ? message.guild.channels.cache.get(cfg.channelId) : message.channel;
  if (!ch?.send) return;
  let body = fill(cfg.message, member, level);
  if (roles.length) body += `\n-# Rôle gagné : ${roles.map(r => `<@&${r.id}>`).join(', ')}`;
  await ch.send({ ...payload({ title: 'Niveau supérieur', body, color: COLORS.gray }), allowedMentions: { users: [member.id] } }).catch(() => {});
}

// Appelé pour chaque message qui n'est pas une commande.
async function onMessage(message) {
  if (!message.guild || message.author?.bot || !message.member) return;
  const raw = store.peek(message.guild.id, KEY);
  if (!raw?.enabled) return;
  const cfg = normalize(raw);
  if (cfg.noXpChannels.includes(message.channelId) || (message.channel?.parentId && cfg.noXpChannels.includes(message.channel.parentId))) return;
  if (cfg.noXpRoles.some(id => message.member.roles.cache.has(id))) return;
  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  if (cfg.cooldown && now - (cooldowns.get(key) || 0) < cfg.cooldown * 1000) return;
  cooldowns.set(key, now);
  if (cooldowns.size > 50000) cooldowns.clear();

  const cur = userData(message.guild.id, message.author.id);
  const gain = cfg.xpMin + Math.floor(Math.random() * (cfg.xpMax - cfg.xpMin + 1));
  const before = levelFromXp(cur.xp).level;
  const xp = cur.xp + gain;
  writeUser(message.guild.id, message.author.id, { xp, messages: cur.messages + 1 });
  const after = levelFromXp(xp).level;
  if (after > before) {
    const roles = await applyRewards(message.member, after, cfg);
    await announce(message, message.member, after, cfg, roles);
  }
}

// Changement manuel (setxp, addxp…) : remet les récompenses à jour.
async function setXp(member, xp) {
  const cur = userData(member.guild.id, member.id);
  const value = Math.max(0, Math.min(Math.floor(xp), 1e9));
  writeUser(member.guild.id, member.id, value ? { xp: value, messages: cur.messages } : null);
  await applyRewards(member, levelFromXp(value).level, config(member.guild.id));
  return levelFromXp(value);
}

function resetAll(guildId) {
  store.set(guildId, DATA, {});
}

module.exports = {
  KEY, DATA, DEFAULTS, DEFAULT_MESSAGE, LIMITS,
  config, setConfig, needFor, levelFromXp, totalForLevel, userData, ranking, rankOf,
  onMessage, setXp, resetAll, applyRewards, fill,
};
