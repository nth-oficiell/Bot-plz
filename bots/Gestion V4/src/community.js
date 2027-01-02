// Fonctions communauté, réglées par serveur : anniversaires, starboard, messages programmés,
// alertes YouTube et rappel de bump Disboard. Une seule boucle (1 min) pour tout ce qui est à l'heure.
const store = require('./store');
const { payload, COLORS } = require('./core');
const { textBox, brut } = require('./ui');

const KEY = 'community';
const TZ = 'Europe/Paris';
const DISBOARD_ID = '302050872383242240';
const BUMP_MS = 2 * 60 * 60 * 1000;
const YT_EVERY_MS = 10 * 60 * 1000;
const MAX_SCHEDULES = 10;
const MAX_YT = 5;

const DEFAULTS = {
  birthdays: {},                        // userId -> 'MM-JJ'
  bday: { channelId: null, roleId: null, message: '🎂 Joyeux anniversaire {user} !', hour: 9, lastDay: null, roleGiven: [] },
  star: { channelId: null, emoji: '⭐', threshold: 3, posted: {} },
  schedules: [],                        // { id, channelId, text, every: 'jour'|'semaine'|'heure', hour, minute, weekday, next }
  yt: [],                               // { ytId, name, channelId, roleId, last }
  bump: { channelId: null, roleId: null, nextAt: 0, reminded: true },
};

const cfg = gid => store.get(gid, KEY, DEFAULTS);
const save = () => store.save();

// ---------- heure de Paris ----------
function parisParts(t = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
    .formatToParts(new Date(t)).map(x => [x.type, x.value]));
  const wd = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[p.weekday];
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, wd, day: `${p.year}-${p.month}-${p.day}`, md: `${p.month}-${p.day}` };
}

// Prochaine échéance (timestamp) après `from` pour un message programmé, à l'heure de Paris.
function nextRun(s, from = Date.now()) {
  if (s.every === 'heure') {
    const step = 60 * 60 * 1000;
    let t = Math.floor(from / 60000) * 60000;
    for (let i = 0; i < 61; i++) { t += 60000; if (parisParts(t).mi === s.minute) return t; }
    return from + step;
  }
  // On avance minute par minute (au plus 8 jours) : simple et juste même aux changements d'heure.
  let t = Math.floor(from / 60000) * 60000 + 60000;
  const limit = from + 8 * 24 * 3600 * 1000;
  while (t < limit) {
    const p = parisParts(t);
    if (p.h === s.hour && p.mi === s.minute && (s.every !== 'semaine' || p.wd === s.weekday)) return t;
    t += 60000;
  }
  return from + 24 * 3600 * 1000;
}

// ---------- anniversaires ----------
function parseBirthday(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.]\d{2,4})?$/);
  if (!m) return null;
  const d = +m[1], mo = +m[2];
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (!max || d < 1 || d > max) return null;
  return `${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const fmtBirthday = md => { const [mo, d] = md.split('-').map(Number); return `${d} ${['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'][mo - 1]}`; };

// Jours avant le prochain anniversaire (0 = aujourd'hui).
function daysUntil(md, now = parisParts()) {
  const [mo, d] = md.split('-').map(Number);
  const today = Date.UTC(now.y, now.mo - 1, now.d);
  let next = Date.UTC(now.y, mo - 1, d);
  if (next < today) next = Date.UTC(now.y + 1, mo - 1, d);
  return Math.round((next - today) / 86400000);
}

async function runBirthdays(client, guild, c, now) {
  const b = c.bday;
  if (!b.channelId || b.lastDay === now.day || now.h < b.hour) return;
  b.lastDay = now.day;
  // Retire le rôle d'anniversaire de la veille.
  if (b.roleId && b.roleGiven.length) {
    for (const id of b.roleGiven) {
      const m = await guild.members.fetch(id).catch(() => null);
      if (m) await m.roles.remove(b.roleId, 'Fin de la journée d\'anniversaire').catch(() => {});
    }
    b.roleGiven = [];
  }
  const leap = now.md === '02-28' && !(now.y % 4 === 0 && (now.y % 100 !== 0 || now.y % 400 === 0));
  const ids = Object.entries(c.birthdays).filter(([, md]) => md === now.md || (leap && md === '02-29')).map(([id]) => id);
  save();
  if (!ids.length) return;
  const channel = guild.channels.cache.get(b.channelId);
  const members = [];
  for (const id of ids) {
    const m = await guild.members.fetch(id).catch(() => null);
    if (m) members.push(m);
  }
  if (!members.length) return;
  for (const m of members) {
    if (b.roleId) { const ok = await m.roles.add(b.roleId, 'Anniversaire').then(() => true).catch(() => false); if (ok) b.roleGiven.push(m.id); }
  }
  save();
  if (!channel?.isTextBased?.()) return;
  const text = members.map(m => String(b.message || DEFAULTS.bday.message).replaceAll('{user}', `<@${m.id}>`).replaceAll('{username}', m.user.username).replaceAll('{server}', guild.name)).join('\n');
  await channel.send({ ...payload({ title: 'Anniversaire', body: text.slice(0, 3800), color: COLORS.gray }), allowedMentions: { users: members.map(m => m.id) } }).catch(() => {});
}

// ---------- starboard ----------
const sameEmoji = (reaction, emoji) => {
  const e = reaction.emoji;
  return e.id ? emoji.includes(e.id) : e.name === emoji;
};

async function onReaction(reaction) {
  const msg = reaction.message;
  if (!msg.guild) return;
  const c = store.peek(msg.guild.id, KEY);
  const s = c?.star;
  if (!s?.channelId || msg.channelId === s.channelId || !sameEmoji(reaction, s.emoji)) return;
  if (reaction.partial) await reaction.fetch().catch(() => null);
  if (msg.partial) await msg.fetch().catch(() => null);
  if (!msg.author || msg.author.bot) return;
  // Discord donne 100 personnes au plus par demande : au-delà, on part du total et on enlève ce qu'on a vu à enlever.
  const users = await reaction.users.fetch().catch(() => null);
  const own = users ? users.filter(u => u.bot || u.id === msg.author.id).size : 0;
  const count = Math.max(0, users && reaction.count <= 100 ? users.size - own : (reaction.count || 0) - own);
  const board = msg.guild.channels.cache.get(s.channelId);
  if (!board?.isTextBased?.()) return;
  const image = msg.attachments.find(a => /^image\//.test(a.contentType || ''))?.url || null;
  const body = `${msg.content ? msg.content.slice(0, 1500) : '*(pièce jointe)*'}\n\n-# ${s.emoji} **${count}** · <@${msg.author.id}> dans <#${msg.channelId}> · [Aller au message](${msg.url})`;
  const p = payload({ title: msg.member?.displayName || msg.author.username, body, image, color: COLORS.gray });
  const existing = s.posted[msg.id];
  if (existing) {
    const posted = await board.messages.fetch(existing).catch(() => null);
    if (posted) { await posted.edit(p).catch(() => {}); return; }
  }
  if (count < s.threshold) return;
  const sent = await board.send(p).catch(() => null);
  if (!sent) return;
  s.posted[msg.id] = sent.id;
  const keys = Object.keys(s.posted);
  if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete s.posted[k];
  save();
}

// ---------- messages programmés ----------
async function runSchedules(guild, c) {
  const now = Date.now();
  let changed = false;
  for (const s of c.schedules) {
    if (!s.next || s.next > now) continue;
    const ch = guild.channels.cache.get(s.channelId);
    if (ch?.isTextBased?.()) await brut(() => ch.send({ ...textBox(s.text.slice(0, 2000)), allowedMentions: { parse: ['roles', 'users'] } })).catch(() => {});
    s.next = nextRun(s, now);
    changed = true;
  }
  if (changed) save();
}

// ---------- YouTube ----------
async function fetchText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; GlowBots)', 'accept-language': 'fr' } });
    return r.ok ? await r.text() : null;
  } catch { return null; } finally { clearTimeout(t); }
}

// Accepte un lien de chaîne, un @pseudo ou un identifiant UC… ; renvoie { ytId, name } ou null.
async function resolveYouTube(input) {
  const s = String(input || '').trim();
  let id = (s.match(/(UC[\w-]{22})/) || [])[1];
  if (!id) {
    const handle = (s.match(/@([\w.\-]{3,30})/) || [])[1];
    if (!handle) return null;
    const html = await fetchText(`https://www.youtube.com/@${handle}`);
    id = html && ((html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/channel_id=(UC[\w-]{22})/) || [])[1]);
    if (!id) return null;
  }
  const feed = await latestVideos(id);
  if (!feed) return null;
  return { ytId: id, name: feed.name, last: feed.videos[0]?.id || null };
}

async function latestVideos(ytId) {
  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${ytId}`);
  if (!xml) return null;
  const name = ((xml.match(/<author>\s*<name>([^<]+)<\/name>/) || [])[1] || 'Chaîne YouTube').replace(/&amp;/g, '&');
  const videos = [...xml.matchAll(/<entry>[\s\S]*?<yt:videoId>([\w-]{11})<\/yt:videoId>[\s\S]*?<title>([^<]*)<\/title>/g)]
    .map(m => ({ id: m[1], title: m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'") }));
  return { name, videos };
}

let ytLast = 0;
async function runYouTube(client) {
  if (Date.now() - ytLast < YT_EVERY_MS) return;
  ytLast = Date.now();
  for (const gid of store.guildsWith(KEY)) {
    const guild = client.guilds.cache.get(gid);
    const c = store.peek(gid, KEY);
    if (!guild || !c?.yt?.length) continue;
    for (const y of c.yt) {
      const feed = await latestVideos(y.ytId);
      if (!feed?.videos.length) continue;
      const idx = feed.videos.findIndex(v => v.id === y.last);
      const fresh = (idx === -1 ? feed.videos.slice(0, 1) : feed.videos.slice(0, idx)).reverse();
      y.last = feed.videos[0].id;
      y.name = feed.name;
      store.save();
      const ch = guild.channels.cache.get(y.channelId);
      if (!ch?.isTextBased?.()) continue;
      for (const v of fresh.slice(0, 3)) {
        await ch.send({ ...payload({ title: 'Nouvelle vidéo', body: `${y.roleId ? `<@&${y.roleId}> ` : ''}**${feed.name}** a publié une vidéo : **${v.title}**\nhttps://www.youtube.com/watch?v=${v.id}`, image: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` }), allowedMentions: { roles: y.roleId ? [y.roleId] : [] } }).catch(() => {});
      }
    }
  }
}

// ---------- bump Disboard ----------
function isBumpDone(message) {
  if (message.author?.id !== DISBOARD_ID) return false;
  const text = (message.embeds || []).map(e => `${e.description || ''} ${e.title || ''}`).join(' ');
  return /bump (effectué|done)|👍/i.test(text);
}

function onMessage(message) {
  if (!message.guild || !isBumpDone(message)) return false;
  const c = store.peek(message.guild.id, KEY);
  if (!c?.bump?.channelId) return false;
  c.bump.nextAt = Date.now() + BUMP_MS;
  c.bump.reminded = false;
  c.bump.lastChannel = message.channelId;
  save();
  message.channel.send(payload({ title: 'Merci pour le bump !', body: `Prochain bump possible <t:${Math.floor(c.bump.nextAt / 1000)}:R>. Je préviendrai ici.`, color: COLORS.gray })).catch(() => {});
  return true;
}

async function runBump(guild, c) {
  const b = c.bump;
  if (!b.channelId || b.reminded || !b.nextAt || b.nextAt > Date.now()) return;
  b.reminded = true;
  save();
  const ch = guild.channels.cache.get(b.channelId);
  if (!ch?.isTextBased?.()) return;
  await ch.send({ ...payload({ title: 'Il est l\'heure de bump', body: `${b.roleId ? `<@&${b.roleId}> ` : ''}Tape \`/bump\` pour faire remonter le serveur sur Disboard.`, color: COLORS.gray }), allowedMentions: { roles: b.roleId ? [b.roleId] : [] } }).catch(() => {});
}

// ---------- boucle ----------
let timer = null;
let busy = false;
async function tick(client) {
  if (busy) return;
  busy = true;
  try {
    const now = parisParts();
    for (const gid of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(gid);
      if (!guild) continue;
      const c = cfg(gid);
      await runBirthdays(client, guild, c, now).catch(e => console.error('[anniversaires]', e.message));
      await runSchedules(guild, c).catch(e => console.error('[programmés]', e.message));
      await runBump(guild, c).catch(e => console.error('[bump]', e.message));
    }
    await runYouTube(client).catch(e => console.error('[youtube]', e.message));
  } finally { busy = false; }
}

function start(client) {
  if (timer) return;
  timer = setInterval(() => tick(client), 60 * 1000);
  timer.unref?.();
  setTimeout(() => tick(client), 5000).unref?.();
}

module.exports = {
  KEY, cfg, save, DEFAULTS, MAX_SCHEDULES, MAX_YT, DISBOARD_ID,
  parisParts, nextRun, parseBirthday, fmtBirthday, daysUntil, resolveYouTube, latestVideos,
  onReaction, onMessage, tick, start, _isBumpDone: isBumpDone,
};
