// Classements en direct (+live) : une catégorie + 3 salons verrouillés dont l'image
// se met à jour toutes les 30 secondes (top vocal, top messages, top duos).
const { ChannelType, PermissionFlagsBits, AttachmentBuilder } = require('discord.js');
const store = require('./store');
const voicestats = require('./voicestats');
const levels = require('./levels');
const img = require('./leaderimg');

const KEY = 'live';
const CAT_NAME = 'Leaderboards (app on change stv)';
const INTERVAL = 30000;
const ACCENT = { voc: '#8b7cff', msgs: '#4fc3f7', duos: '#ff7eb6' };
const TITLES = { voc: 'Top vocal', msgs: 'Top messages', duos: 'Top duos' };
const CHANNELS = ['top-voc', 'top-msgs', 'top-duos'];

let timer = null;
let clientRef = null;

function cfg(guildId) {
  const c = store.get(guildId, KEY, { category: null, channels: {}, messages: {}, bg: {}, enabled: false });
  c.channels = c.channels || {}; c.messages = c.messages || {}; c.bg = c.bg || {};
  return c;
}

const name = (guild, id) => guild.members.cache.get(id)?.displayName || guild.members.cache.get(id)?.user?.username || 'Membre parti';

function rows(guild, kind) {
  if (kind === 'msgs') {
    return levels.ranking(guild.id).slice().sort((a, b) => b.messages - a.messages).slice(0, 10)
      .map(e => ({ name: name(guild, e.id), value: `${e.messages} msg`, amount: e.messages }));
  }
  if (kind === 'duos') {
    return Object.entries(voicestats.duoTotals(guild.id)).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([pk, ms]) => { const [a, b] = pk.split('|'); return { name: `${name(guild, a)} + ${name(guild, b)}`, value: voicestats.fmt(ms), amount: ms }; });
  }
  const t = voicestats.totals(guild.id);
  return Object.entries(t).filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([id, ms]) => ({ name: name(guild, id), value: voicestats.fmt(ms), amount: ms }));
}

async function renderChannel(guild, kind) {
  const c = cfg(guild.id);
  const chId = c.channels[kind];
  if (!chId) return;
  const ch = guild.channels.cache.get(chId);
  if (!ch) return;
  const data = rows(guild, kind);
  const buf = await img.genCard({
    title: TITLES[kind],
    subtitle: 'Mise à jour toutes les 30 secondes',
    rows: data, accent: ACCENT[kind], bg: c.bg[kind] || c.bg.all || '',
  });
  const payload = buf
    ? { files: [new AttachmentBuilder(buf, { name: `${kind}.png` })], content: '', embeds: [] }
    : { content: `## ${TITLES[kind]}\n${data.length ? data.map((r, n) => `**${n + 1}.** ${r.name} — ${r.value}`).join('\n') : 'Personne pour l’instant.'}`, embeds: [], files: [] };
  try {
    const msgId = c.messages[kind];
    const msg = msgId && await ch.messages.fetch(msgId).catch(() => null);
    if (msg) await msg.edit(payload);
    else { const m = await ch.send(payload); c.messages[kind] = m.id; store.save(); }
  } catch (e) { console.error('[live] rendu', kind, e.message); }
}

async function tickGuild(guild) {
  const c = cfg(guild.id);
  if (!c.enabled) return;
  for (const kind of ['voc', 'msgs', 'duos']) await renderChannel(guild, kind);
}

function start(client) {
  clientRef = client;
  if (timer) return;
  const run = async () => { for (const g of client.guilds.cache.values()) { try { if (cfg(g.id).enabled) await tickGuild(g); } catch (e) { console.error('[live]', e.message); } } };
  timer = setInterval(run, INTERVAL);
  run();
}

// Crée la catégorie et les 3 salons verrouillés, puis lance les classements.
async function create(guild) {
  const c = cfg(guild.id);
  const me = guild.members.me;
  if (!me?.permissions?.has(PermissionFlagsBits.ManageChannels)) return { ok: false, error: 'Il me manque la permission « Gérer les salons ».' };
  let category = c.category && guild.channels.cache.get(c.category);
  if (!category) category = await guild.channels.create({ name: CAT_NAME, type: ChannelType.GuildCategory });
  const deny = [{ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads] }];
  for (let i = 0; i < CHANNELS.length; i++) {
    const kind = ['voc', 'msgs', 'duos'][i];
    let ch = c.channels[kind] && guild.channels.cache.get(c.channels[kind]);
    if (!ch) {
      ch = await guild.channels.create({ name: CHANNELS[i], type: ChannelType.GuildText, parent: category.id, permissionOverwrites: deny });
      c.channels[kind] = ch.id;
    }
    c.messages[kind] = null;
  }
  c.category = category.id;
  c.enabled = true;
  store.save();
  if (clientRef) await tickGuild(guild);
  return { ok: true, category };
}

function stop(guildId) {
  const c = cfg(guildId);
  c.enabled = false;
  store.save();
}

function setBg(guildId, kind, url) {
  const c = cfg(guildId);
  if (kind === 'all') c.bg = { all: url };
  else c.bg[kind] = url;
  store.save();
}

module.exports = { start, create, stop, setBg, cfg, CHANNELS, CAT_NAME, imageAvailable: img.available };
