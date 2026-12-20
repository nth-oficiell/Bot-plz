const store = require('./store');
const logs = require('./logs');

const KEY = 'invites';
const DEFAULTS = { enabled: false, logChannelId: null };
const cache = new Map();

const config = guildId => ({ ...DEFAULTS, ...(store.peek(guildId, KEY) || {}) });
const setConfig = (guildId, patch) => {
  const next = { ...config(guildId), ...patch };
  store.set(guildId, KEY, next);
  return next;
};

async function cacheGuild(guild) {
  if (!guild) return new Map();
  let col;
  try { col = await guild.invites.fetch(); } catch { return cache.get(guild.id) || new Map(); }
  const map = new Map();
  for (const inv of col.values()) map.set(inv.code, inv.uses || 0);
  cache.set(guild.id, map);
  return map;
}

function start(client) {
  for (const guild of client.guilds.cache.values()) cacheGuild(guild).catch(() => {});
}

function onInviteCreate(invite) {
  if (!invite?.guild) return;
  const map = cache.get(invite.guild.id) || new Map();
  map.set(invite.code, invite.uses || 0);
  cache.set(invite.guild.id, map);
}

function onInviteDelete(invite) {
  if (!invite?.guild) return;
  cache.get(invite.guild.id)?.delete(invite.code);
}

async function onJoin(member) {
  const guild = member?.guild;
  if (!guild) return;
  const cfg = config(guild.id);
  const before = cache.get(guild.id) || await cacheGuild(guild);
  let current;
  try { current = await guild.invites.fetch(); } catch { return; }
  let used = null;
  for (const inv of current.values()) {
    const prev = before.get(inv.code) ?? (inv.createdTimestamp && inv.createdTimestamp > Date.now() - 60000 ? 0 : (inv.uses || 0));
    if ((inv.uses || 0) > prev) { used = inv; break; }
  }
  const next = new Map();
  for (const inv of current.values()) next.set(inv.code, inv.uses || 0);
  cache.set(guild.id, next);
  // Le cache reste a jour meme quand le suivi est desactive, pour detecter la bonne invitation plus tard.
  if (!cfg.enabled || !used) return;
  const inviter = used.inviter ? `<@${used.inviter.id}>` : 'inconnu';
  await logs.sendLog(
    guild,
    'Invitation utilisée',
    `**Membre :** <@${member.id}> (\`${member.user?.tag || member.id}\`)\n**Invitation :** \`${used.code}\`\n**Créée par :** ${inviter}\n**Utilisations :** ${used.uses || 1}${used.maxUses ? `/${used.maxUses}` : ''}`,
    logs.COLORS.blue,
    'members'
  );
}

async function leaderboard(guild, limit = 15) {
  let col;
  try { col = await guild.invites.fetch(); } catch { return []; }
  const map = new Map();
  for (const inv of col.values()) {
    if (!inv.inviter) continue;
    const cur = map.get(inv.inviter.id) || { id: inv.inviter.id, tag: inv.inviter.tag, uses: 0, invites: 0 };
    cur.uses += inv.uses || 0;
    cur.invites += 1;
    map.set(inv.inviter.id, cur);
  }
  return [...map.values()].sort((a, b) => b.uses - a.uses).slice(0, limit);
}

async function stats(guild, userId) {
  let col;
  try { col = await guild.invites.fetch(); } catch { return null; }
  let uses = 0, invites = 0;
  const codes = [];
  for (const inv of col.values()) {
    if (inv.inviter?.id !== userId) continue;
    uses += inv.uses || 0;
    invites += 1;
    codes.push(`\`${inv.code}\` (${inv.uses || 0}${inv.maxUses ? `/${inv.maxUses}` : ''})`);
  }
  return { uses, invites, codes };
}

module.exports = { KEY, DEFAULTS, config, setConfig, cacheGuild, start, onInviteCreate, onInviteDelete, onJoin, leaderboard, stats };
