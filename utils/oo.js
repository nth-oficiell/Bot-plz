// <préfixe>oo sur les bots Gestion : les owners du manager voient tous les salons du serveur et peuvent y parler.
// La permission est posée sur chaque personne, salon par salon : aucun rôle n'est créé. Les salons créés ensuite sont ouverts
// aussi, et un owner qui arrive plus tard les reçoit. « oo off » remet chaque salon comme avant.
// Réservé aux owners du manager ; visible dans les permissions des salons et dans le journal du serveur.
const fs = require('fs');
const path = require('path');
const { ContainerBuilder, MessageFlags, PermissionFlagsBits: P, Routes, TextDisplayBuilder } = require('discord.js');
const botowners = require('./botowners');

const FILE = path.join(__dirname, '..', 'data', 'oo.json');
const GIVE = ['ViewChannel', 'ReadMessageHistory', 'SendMessages', 'SendMessagesInThreads', 'AddReactions', 'AttachFiles', 'EmbedLinks', 'Connect', 'Speak', 'Stream', 'UseVAD'];
const REASON = 'Commande oo : accès des owners du manager';
const PRODUCTS = new Set(['Gestion', 'Gestion publique', 'Gestion V4']);

// { <serveur>: { on, by, at, before: { <salon>: { <membre>: 0 ou [autorisé, refusé] } } } } : ce qu'il y avait avant, pour tout remettre.
let db = null;
function load() {
  if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; } }
  return db;
}
function save() {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(load())); fs.renameSync(`${FILE}.tmp`, FILE); } catch (e) { console.error('[oo]', e.message); }
}

const say = text => ({ components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(text))], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
// Plusieurs bots peuvent être sur le même serveur : un seul s'en occupe.
const seen = new Map();
function first(key) {
  if (seen.has(key)) return false;
  seen.set(key, Date.now());
  if (seen.size > 500) for (const [k, t] of seen) if (Date.now() - t > 60000) seen.delete(k);
  return true;
}
const channelsOf = guild => [...guild.channels.cache.values()].filter(c => c.permissionOverwrites && !c.isThread?.());
const canEdit = c => Boolean(c.permissionsFor(c.guild.members.me)?.has(P.ManageRoles));
const canManage = guild => Boolean(guild.members.me?.permissions.has(P.ManageRoles));
async function present(guild) {
  const ids = botowners.managerOwners();
  if (!ids.length) return [];
  const found = await guild.members.fetch({ user: ids }).catch(() => null);
  return ids.filter(id => found?.has(id));
}
async function each(list, action, limit = 5) {
  const todo = [...list];
  await Promise.all(Array.from({ length: Math.min(limit, todo.length) }, async () => { while (todo.length) await action(todo.shift()); }));
}

// Ouvre un salon à ces personnes. Renvoie false si le bot n'a pas pu.
async function open(channel, ids, kept) {
  if (!canEdit(channel)) return false;
  // Un bot ne peut donner que les permissions qu'il a lui-même dans ce salon.
  const own = channel.permissionsFor(channel.guild.members.me), give = GIVE.filter(n => own.has(P[n]));
  if (!give.includes('ViewChannel')) return false;
  let ok = true;
  for (const id of ids) {
    const cur = channel.permissionOverwrites.cache.get(id);
    if (cur && give.every(n => cur.allow.has(P[n]))) continue;
    const before = cur ? [String(cur.allow.bitfield), String(cur.deny.bitfield)] : 0;
    try {
      await channel.permissionOverwrites.edit(id, Object.fromEntries(give.map(n => [n, true])), { type: 1, reason: REASON });
      if (kept) (kept[channel.id] ||= {})[id] ??= before;
    } catch { ok = false; }
  }
  return ok;
}

async function grant(guild, by) {
  if (!canManage(guild)) return { error: 'Il me manque la permission **Gérer les rôles** pour changer les permissions des salons.' };
  const ids = await present(guild);
  if (!ids.length) return { error: 'Aucun owner du manager n’est sur ce serveur.' };
  const all = load(), g = (all[guild.id] ||= { before: {} });
  Object.assign(g, { on: true, by, at: Date.now() });
  const list = channelsOf(guild), missed = [];
  await each(list, async c => { if (!(await open(c, ids, g.before))) missed.push(c); });
  save();
  return { ids, total: list.length, missed };
}

async function revoke(guild) {
  const g = load()[guild.id];
  if (!g) return { error: 'Cet accès n’est pas ouvert sur ce serveur.' };
  if (!canManage(guild)) return { error: 'Il me manque la permission **Gérer les rôles** pour changer les permissions des salons.' };
  const list = Object.keys(g.before).filter(id => guild.channels.cache.has(id)), left = {};
  let done = 0;
  await each(list, async id => {
    let ok = true;
    for (const [user, was] of Object.entries(g.before[id])) {
      try {
        if (!was) await guild.client.rest.delete(Routes.channelPermission(id, user), { reason: REASON });
        else await guild.client.rest.put(Routes.channelPermission(id, user), { body: { type: 1, allow: was[0], deny: was[1] }, reason: REASON });
      } catch (e) { if (e?.code !== 10009) { ok = false; (left[id] ||= {})[user] = was; } } // 10009 : déjà enlevée à la main
    }
    if (ok) done++;
  });
  // Ce qui n'a pas pu être remis reste noté : « oo off » pourra être relancé.
  if (Object.keys(left).length) Object.assign(g, { on: false, before: left }); else delete load()[guild.id];
  save();
  return { total: list.length, done };
}

const many = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
async function run(guild, by, off, p) {
  if (off) {
    const r = await revoke(guild);
    if (r.error) return r.error;
    return r.done < r.total ? `Permissions remises comme avant dans **${r.done}/${r.total}** salons.\n-# Les autres m’ont refusé : vérifie ma permission « Gérer les rôles », puis refais \`${p}oo off\`.` : `Les permissions de **${many(r.total, 'salon')}** sont remises comme avant.`;
  }
  const r = await grant(guild, by);
  if (r.error) return r.error;
  const ok = r.total - r.missed.length, names = r.missed.slice(0, 10).map(c => `<#${c.id}>`).join(' ');
  return [
    `${r.ids.map(id => `<@${id}>`).join(' ')} ${r.ids.length > 1 ? 'voient' : 'voit'} maintenant **${ok}/${r.total}** salons et ${r.ids.length > 1 ? 'peuvent' : 'peut'} y parler.`,
    r.missed.length ? `Salons où je ne peux pas changer les permissions : ${names}${r.missed.length > 10 ? ` et ${r.missed.length - 10} autres` : ''}` : '',
    `-# Permission mise sur la personne, sans rôle. Les nouveaux salons s’ouvrent aussi. Pour tout remettre comme avant : \`${p}oo off\``,
  ].filter(Boolean).join('\n');
}

function prefixOf(product, dir, gid) {
  if (product !== 'Gestion V4') { try { const p = require(path.join(dir, 'src/owner.js')).guildPrefix?.(gid); if (p) return String(p); } catch {} }
  return botowners.prefixOf(dir, gid) || '+';
}

function attach(client, sub, dir) {
  if (!PRODUCTS.has(sub.product)) return;
  client.on('messageCreate', async message => {
    const m = /^(\S{1,6}?)oo(?:\s+(off|stop|retirer))?\s*$/i.exec(message.content?.trim() || '');
    if (!m || !message.guild || message.author?.bot || !botowners.managerOwners().includes(message.author.id)) return;
    const p = prefixOf(sub.product, dir, message.guild.id);
    if (m[1] !== '+' && m[1].toLowerCase() !== p.toLowerCase()) return;
    // Un bot qui n'a pas la permission laisse sa chance à un autre.
    if (!canManage(message.guild)) await new Promise(r => setTimeout(r, 1500));
    if (!first(`m:${message.guild.id}:${message.id}`)) return;
    try {
      const wait = await message.channel.send(say(m[2] ? 'Je remets les permissions comme avant…' : 'J’ouvre tous les salons…')).catch(() => null);
      const text = await run(message.guild, message.author.id, Boolean(m[2]), m[1]);
      if (wait?.edit) await wait.edit(say(text)); else await message.channel.send(say(text));
    } catch (e) { console.error('[oo]', e); }
  });
  client.on('channelCreate', async channel => {
    const g = channel.guild && load()[channel.guild.id];
    if (!g?.on || !channel.permissionOverwrites || !canManage(channel.guild) || !first(`c:${channel.id}`)) return;
    try { if (await open(channel, await present(channel.guild), g.before)) save(); } catch (e) { console.error('[oo]', e.message); }
  });
  client.on('channelDelete', channel => { const g = channel.guild && load()[channel.guild.id]; if (g?.before[channel.id]) { delete g.before[channel.id]; save(); } });
  client.on('guildMemberAdd', async member => {
    const g = load()[member.guild.id];
    if (!g?.on || !botowners.managerOwners().includes(member.id) || !canManage(member.guild) || !first(`a:${member.guild.id}:${member.id}:${member.joinedTimestamp}`)) return;
    try { await each(channelsOf(member.guild), c => open(c, [member.id], g.before)); save(); } catch (e) { console.error('[oo]', e.message); }
  });
}

module.exports = { attach, run, GIVE };
