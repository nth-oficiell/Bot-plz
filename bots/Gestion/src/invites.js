const { MessageFlags } = require('discord.js');
const store = require('./store');
const { V2 } = require('./ui');
const { fiche } = require('./kit');
const pages = require('./pages');

const KEY = 'invites';
const PER_PAGE = 15;
const cache = new Map();   // guildId -> Map(code -> { uses, max, inviter })
const gone = new Map();    // guildId -> invitations supprimées récemment
const queue = new Map();   // guildId -> file d'attente des arrivées

function data(guildId) {
  const d = store.get(guildId, KEY, {});
  d.members ||= {}; d.bonus ||= {};
  return d;
}

const snap = (i) => ({ uses: i.uses || 0, max: i.maxUses || 0, inviter: i.inviterId || i.inviter?.id || null });

async function fetchInvites(guild) {
  const list = await guild.invites.fetch({ cache: false }).catch(() => null);
  if (!list) return null;
  const map = new Map(list.map((i) => [i.code, snap(i)]));
  if (guild.vanityURLCode) {
    const v = await guild.fetchVanityData().catch(() => null);
    if (v) map.set(v.code, { uses: v.uses || 0, max: 0, inviter: null, vanity: true });
  }
  return map;
}

async function cacheGuild(guild) {
  const map = await fetchInvites(guild);
  if (map) cache.set(guild.id, map);
}

async function init(client) {
  for (const guild of client.guilds.cache.values()) await cacheGuild(guild);
}

function onInviteCreate(invite) {
  cache.get(invite.guild?.id)?.set(invite.code, snap(invite));
}

function onInviteDelete(invite) {
  const id = invite.guild?.id;
  const old = cache.get(id)?.get(invite.code);
  if (!old) return;
  cache.get(id).delete(invite.code);
  gone.set(id, [...(gone.get(id) || []).filter((g) => Date.now() - g.at < 10000), { ...old, code: invite.code, at: Date.now() }]);
}

async function findUsed(guild) {
  const before = cache.get(guild.id);
  const after = await fetchInvites(guild);
  if (!after) return null;
  cache.set(guild.id, after);
  if (!before) return null;
  for (const [code, inv] of after) {
    if (inv.uses > (before.get(code)?.uses ?? 0)) return { code, ...inv };
  }
  // Invitation à usage limité, supprimée par Discord au dernier usage
  const lost = [
    ...[...before].filter(([code]) => !after.has(code)).map(([code, inv]) => ({ code, ...inv })),
    ...(gone.get(guild.id) || []).filter((g) => Date.now() - g.at < 10000),
  ];
  gone.delete(guild.id);
  return lost.find((i) => i.max && i.uses === i.max - 1) || null;
}

function onJoin(member) {
  const id = member.guild.id;
  const next = (queue.get(id) || Promise.resolve()).then(async () => {
    const used = await findUsed(member.guild);
    const d = data(id);
    const previous = d.members[member.id];
    d.members[member.id] = {
      inviter: used?.inviter || null,
      vanity: !!used?.vanity,
      self: used?.inviter === member.id,
      rejoin: !!previous,
      left: false,
    };
    store.save();
    if (used?.inviter && !used.vanity && used.inviter !== member.id && !previous) await reward(member.guild, used.inviter).catch(() => {});
  }).catch((e) => console.error('[invites]', e));
  queue.set(id, next);
  return next;
}

// Récompenses : un rôle donné quand l'invitant atteint un nombre d'invitations valides.
async function reward(guild, userId) {
  const d = data(guild.id), tiers = (d.rewards || []).slice().sort((a, b) => a.n - b.n);
  if (!tiers.length) return;
  const total = stats(guild.id, userId).total;
  const m = await guild.members.fetch(userId).catch(() => null);
  if (!m) return;
  for (const r of tiers) if (total >= r.n && !m.roles.cache.has(r.role)) {
    await m.roles.add(r.role, `Récompense : ${r.n} invitations`).catch(() => {});
    m.send(require('./kit').note(`Bravo, tu as atteint **${r.n} invitations** sur **${guild.name}** : tu reçois un nouveau rôle.`)).catch(() => {});
  }
}

function onLeave(member) {
  const entry = data(member.guild.id).members[member.id];
  if (!entry) return;
  entry.left = true;
  store.save();
}

// Total = valides + bonus. Invalide : parti ou auto-invitation. Rejoin : déjà venu auparavant.
function stats(guildId, userId) {
  const d = data(guildId);
  const s = { valid: 0, invalid: 0, rejoin: 0, bonus: d.bonus[userId] || 0 };
  for (const m of Object.values(d.members)) {
    if (m.inviter !== userId || m.cleared) continue;
    if (m.left || m.self) s.invalid++;
    else if (m.rejoin) s.rejoin++;
    else s.valid++;
  }
  s.total = s.valid + s.bonus;
  return s;
}

function addBonus(guildId, userId, n) {
  const d = data(guildId);
  d.bonus[userId] = (d.bonus[userId] || 0) + n;
  store.save();
}

function clear(guildId, userId) {
  const d = data(guildId);
  for (const m of Object.values(d.members)) if (!userId || m.inviter === userId) m.cleared = true;
  if (userId) delete d.bonus[userId];
  else d.bonus = {};
  store.save();
}

const line = (s) => `**${s.total}** invitations (valides : ${s.valid}, invalides : ${s.invalid}, bonus : ${s.bonus}, revenus : ${s.rejoin})`;

// Fiche sans couleur, avec la photo à droite s’il y en a une.
const box = (title, body, { thumb, rows = [] } = {}) => fiche({ title, side: thumb, parts: [body], rows });

// view : 'top' (classement) ou 'invited' (membres invités par target)
async function list(guild, view, page, authorId, target) {
  const d = data(guild.id);
  let title, items, unit;
  if (view === 'top') {
    const ids = new Set([...Object.values(d.members).map((m) => m.inviter), ...Object.keys(d.bonus)].filter(Boolean));
    items = [...ids].map((id) => [id, stats(guild.id, id)])
      .filter(([, s]) => s.total || s.invalid || s.rejoin)
      .sort((a, b) => b[1].total - a[1].total);
    title = 'Classement des invitations';
    unit = 'membres';
  } else {
    items = Object.entries(d.members).filter(([, m]) => m.inviter === target && !m.cleared);
    const user = await guild.client.users.fetch(target).catch(() => null);
    title = `Invités de ${user?.username || target}`;
    unit = 'invités';
  }
  const t = pages.tranche(items, page, PER_PAGE), p = t.p;
  const rows = t.list.map(([id, v], n) => (view === 'top'
    ? `**${p * PER_PAGE + n + 1}.** <@${id}> : ${line(v)}`
    : `<@${id}> : ${v.left ? 'parti' : 'présent'}`));
  const body = [rows.join('\n') || '*Personne pour l’instant.*', `-# ${items.length} ${unit}`, pages.numero(t)].filter(Boolean).join('\n');
  const id = (to) => `inv:${to < p ? 'prev' : 'next'}:${view}:${to}:${authorId}:${target || 0}`;
  return box(title, body, { rows: [pages.nav(id, t)] });
}

async function onInteraction(i) {
  const [, , view, page, authorId, target] = i.customId.split(':');
  if (i.user.id !== authorId) return i.reply({ components: [require('./ui').card(null, ["Ce menu ne t'appartient pas."])], flags: V2 | MessageFlags.Ephemeral });
  return i.update(await list(i.guild, view, Number(page), authorId, target === '0' ? null : target));
}

module.exports = { reward, init, cacheGuild, onInviteCreate, onInviteDelete, onJoin, onLeave, data, stats, addBonus, clear, line, box, list, onInteraction };
