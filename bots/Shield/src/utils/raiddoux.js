// Mode raid doux : pendant une vague d'arrivées, les salons ralentissent et les nouveaux attendent. Personne n'est expulsé.
const { ChannelType } = require('discord.js');
const db = require('./db');
const { sendLog } = require('./punish');

const DEFAULTS = { on: false, joins: 8, seconds: 30, minutes: 10, slow: 10, active: null };
const LIMITS = { joins: [3, 50], seconds: [5, 300], minutes: [1, 120], slow: [1, 60] };
const waves = new Map(); // serveur -> [{ id, at }]
const ends = new Map();

function config(guildId) {
  const g = db.guild(guildId);
  return (g.softraid = Object.assign(g.softraid || {}, { ...DEFAULTS, ...g.softraid }));
}
function set(guildId, patch) {
  const r = config(guildId);
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    const n = Math.round(Number(patch[k]));
    if (k in patch && Number.isFinite(n)) r[k] = Math.min(hi, Math.max(lo, n));
  }
  if ('on' in patch) r.on = Boolean(patch.on);
  db.save();
  return r;
}

async function hold(member, r) {
  // Déjà exclu plus longtemps : on ne raccourcit pas sa sanction, et on ne la lèvera pas à la fin.
  if (member.communicationDisabledUntilTimestamp > r.active.until) return;
  await member.timeout(Math.min(Math.max(60_000, r.active.until - Date.now()), 28 * 86400_000), 'Mode raid doux').catch(() => {});
  if (!r.active.held.includes(member.id)) r.active.held.push(member.id);
}

function arm(client, gid) {
  const r = config(gid);
  if (!r.active) return;
  clearTimeout(ends.get(gid));
  const t = setTimeout(() => stop(client, gid).catch((e) => console.error('[raid doux]', e.message)), Math.max(0, r.active.until - Date.now()));
  t.unref?.();
  ends.set(gid, t);
}

async function start(guild, recent) {
  const r = config(guild.id);
  r.active = { until: Date.now() + r.minutes * 60_000, prev: {}, held: [] };
  for (const ch of guild.channels.cache.values()) {
    if (ch.type !== ChannelType.GuildText || (ch.rateLimitPerUser || 0) >= r.slow) continue;
    r.active.prev[ch.id] = ch.rateLimitPerUser || 0;
    await ch.setRateLimitPerUser(r.slow, 'Mode raid doux').catch(() => { delete r.active.prev[ch.id]; });
  }
  for (const id of recent) { const m = guild.members.cache.get(id); if (m) await hold(m, r); }
  db.save();
  arm(guild.client, guild.id);
  await sendLog(guild, { title: 'Mode raid doux', lines: [`**${recent.length}** arrivées en ${r.seconds} s : salons ralentis et nouveaux membres en attente jusqu’à <t:${Math.floor(r.active.until / 1000)}:t>.`] });
}

async function stop(client, gid) {
  const r = config(gid);
  if (!r.active || !client.token) return; // bot arrêté : ce sera fait au prochain démarrage
  const guild = client.guilds.cache.get(gid), { prev, held } = r.active;
  clearTimeout(ends.get(gid));
  if (guild) {
    for (const [id, n] of Object.entries(prev)) await guild.channels.cache.get(id)?.setRateLimitPerUser(n, 'Fin du mode raid doux').catch(() => {});
    for (const id of held) await guild.members.cache.get(id)?.timeout(null, 'Fin du mode raid doux').catch(() => {});
  }
  // Effacé à la fin : si le bot s'arrête au milieu, il reprend au prochain démarrage.
  r.active = null;
  db.save();
  if (guild) await sendLog(guild, { title: 'Mode raid doux', lines: ['C’est fini : salons et membres remis comme avant.'] });
}

async function onJoin(member) {
  if (member.user.bot) return;
  const gid = member.guild.id, r = db.guild(gid).softraid;
  if (!r?.on) return;
  if (r.active) { await hold(member, r); return db.save(); }
  const now = Date.now(), list = (waves.get(gid) || []).filter((x) => now - x.at < r.seconds * 1000);
  list.push({ id: member.id, at: now });
  waves.set(gid, list);
  if (list.length >= r.joins) { waves.delete(gid); await start(member.guild, list.map((x) => x.id)); }
}

const restore = (client) => { for (const gid of client.guilds.cache.keys()) if (db.guild(gid).softraid?.active) arm(client, gid); };

module.exports = { LIMITS, config, set, stop, onJoin, restore };
