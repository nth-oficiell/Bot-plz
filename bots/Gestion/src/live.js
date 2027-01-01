// Classements en direct (+live) : une catégorie + 3 salons verrouillés dont l'image
// se met à jour toutes les 30 secondes (top vocal, top messages, top duos).
const fs = require('fs');
const path = require('path');
const { ChannelType, PermissionFlagsBits: F, AttachmentBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, SectionBuilder, ThumbnailBuilder } = require('discord.js');
const store = require('./store');
const voicestats = require('./voicestats');
const msgstats = require('./msgstats');
const img = require('./leaderimg');
const gif = require('./gif');
const { td, sep, V2, ContainerBuilder } = require('./ui');

const KEY = 'live';
const CAT_NAME = 'Leaderboards';
const OLD_CAT_NAME = 'Leaderboards (app on change stv)';
const INTERVAL = 30000;
const INTERVAL_GIF = 60000; // un GIF pèse plusieurs Mo : on l'envoie deux fois moins souvent
const OPACITY = 72;
const MAX_BG = 8 * 1024 * 1024;
const BG_DIR = path.join(__dirname, '..', 'data', 'live');
const KINDS = {
  voc: { channel: 'top-voc', title: 'Top vocal', about: 'Le temps passé en vocal sur le serveur', empty: 'Personne n’est encore passé en vocal', accent: [139, 124, 255] },
  msgs: { channel: 'top-msgs', title: 'Top messages', about: 'Les messages envoyés sur le serveur', empty: 'Aucun message compté pour l’instant', accent: [79, 195, 247] },
  duos: { channel: 'top-duos', title: 'Top duos', about: 'Le temps passé à deux dans le même vocal', empty: 'Aucun duo en vocal pour l’instant', accent: [255, 126, 182] },
};

let timer = null;
const shown = new Map(); // `${guildId}:${kind}` -> dernier contenu affiché
const sentAt = new Map(); // `${guildId}:${kind}` -> dernier envoi
const busy = new Map();  // guildId -> mise à jour en cours

function cfg(guildId) {
  const c = store.get(guildId, KEY, { category: null, channels: {}, messages: {}, bg: {}, enabled: false });
  c.channels = c.channels || {}; c.messages = c.messages || {}; c.bg = c.bg || {}; c.opacity = c.opacity || {};
  return c;
}

// Pseudo lisible par la police de l'image : les emojis et caractères décorés sont ramenés à des lettres ou retirés.
function person(member) {
  const clean = t => String(t || '').normalize('NFKC').replace(/[^\p{Script=Latin}\p{M}\d !-~]/gu, '').replace(/\s+/g, ' ').trim();
  return { name: clean(member.displayName) || clean(member.user.username) || 'Membre', tag: member.user.username, avatar: member.displayAvatarURL({ extension: 'png', forceStatic: true, size: 128 }) };
}

async function rows(guild, kind) {
  const totals = kind === 'voc' ? voicestats.totals(guild.id) : kind === 'duos' ? voicestats.duoTotals(guild.id) : msgstats.totals(guild.id);
  const min = kind === 'msgs' ? 1 : 60000;
  const list = Object.entries(totals).filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1]).slice(0, 40);
  const missing = [...new Set(list.flatMap(([k]) => k.split('|')))].filter(id => !guild.members.cache.has(id));
  if (missing.length) await guild.members.fetch({ user: missing }).catch(() => {});
  const out = [];
  for (const [key, amount] of list) {
    const members = key.split('|').map(id => guild.members.cache.get(id));
    if (members.some(m => !m)) continue; // parti du serveur
    const people = members.map(person);
    out.push({ name: people.map(p => p.name).join(' + '), people, amount, value: kind === 'msgs' ? `${amount.toLocaleString('fr-FR').replace(/\s/g, ' ')} msg` : voicestats.fmt(amount) })
  }
  return out;
}

async function renderChannel(guild, kind) {
  const c = cfg(guild.id), k = KINDS[kind];
  const ch = guild.channels.cache.get(c.channels[kind]) || await guild.channels.fetch(c.channels[kind]).catch(() => null);
  if (!ch) return;
  const data = await rows(guild, kind);
  const bg = c.bg[kind], opacity = c.opacity[kind] ?? OPACITY;
  const bgFile = id => path.join(BG_DIR, `${id}.${c.bgExt?.[kind] || 'png'}`);
  const state = JSON.stringify([data.map(r => [r.name, r.value, r.people.map(p => p.avatar)]), bg && c.bg[bg], opacity, guild.name, guild.icon]);
  const id = `${guild.id}:${kind}`;
  const msg = c.messages[kind] ? await ch.messages.fetch(c.messages[kind]).catch(e => { if (e.code === 10008) return null; throw e; }) : null;
  if (msg && shown.get(id) === state) return; // rien n'a bougé
  const last = sentAt.get(id);
  if (msg && last?.moving && last.look === look && Date.now() - last.at < INTERVAL_GIF - 5000) return;
  const made = await img.genCard({ rows: data, accent: k.accent, empty: k.empty, opacity, bgFile: bg ? bgFile(guild.id, bg) : null });
  const buf = made?.image, name = `${kind}.${made?.moving ? 'gif' : 'png'}`;

  const box = new ContainerBuilder();
  const head = td(`## ${k.title}\n${k.about}`);
  const icon = guild.iconURL({ size: 128 });
  if (icon) box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(head).setThumbnailAccessory(new ThumbnailBuilder().setURL(icon)));
  else box.addTextDisplayComponents(head);
  box.addSeparatorComponents(sep());
  if (buf) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${name}`).setDescription(`${k.title} de ${guild.name}`.slice(0, 200))));
  else box.addTextDisplayComponents(td(data.map((r, j) => `**${j + 1}.** ${r.name} : ${r.value}`).join('\n') || k.empty));
  box.addSeparatorComponents(sep());
  box.addTextDisplayComponents(td(`-# Mis à jour toutes les ${made?.moving ? 'minutes' : '30 secondes'}`));
  const payload = { components: [box], flags: V2, files: buf ? [new AttachmentBuilder(buf, { name })] : [], allowedMentions: { parse: [] } };

  // Un message d'avant les containers ne peut pas en devenir un : on le remplace.
  if (msg?.flags.has(V2)) await msg.edit({ ...payload, attachments: [] });
  else {
    const sent = await ch.send(payload);
    c.messages[kind] = sent.id;
    store.save();
    await msg?.delete().catch(() => {});
  }
  shown.set(id, state);
  sentAt.set(id, { at: Date.now(), moving: !!made?.moving, look });
}

function tickGuild(guild) {
  const was = busy.get(guild.id);
  // Un envoi resté bloqué (Discord qui ne répond pas) ne doit pas arrêter les classements pour toujours.
  if (was && Date.now() - was.at < 3 * 60000) return was;
  const run = (async () => {
    for (const kind of Object.keys(KINDS)) {
      if (!cfg(guild.id).enabled) return;
      try { await renderChannel(guild, kind); } catch (e) { console.error('[live]', kind, e.message); }
    }
  })().finally(() => { if (busy.get(guild.id) === run) busy.delete(guild.id); });
  run.at = Date.now();
  busy.set(guild.id, run);
  return run;
}

function start(client) {
  clearInterval(timer);
  const mine = timer = setInterval(() => {
    // Bot arrêté ou relancé : ce minuteur ne doit pas lui survivre.
    if (!client.token || client.ws?.destroyed) { clearInterval(mine); return; }
    if (!client.isReady?.()) return; // bot pas encore connecté : pas de fetch des membres
    voicestats.flush();
    for (const g of client.guilds.cache.values()) if (store.peek(g.id, KEY)?.enabled) tickGuild(g);
  }, INTERVAL);
  mine.unref?.();
}

// Crée la catégorie et les 3 salons verrouillés (ou reprend ceux qui existent), puis lance les classements.
async function setup(guild, category) {
  const c = cfg(guild.id);
  const cat = category || guild.channels.cache.find(ch => ch.type === ChannelType.GuildCategory && (ch.name === CAT_NAME || ch.name === OLD_CAT_NAME))
    || await guild.channels.create({ name: CAT_NAME, type: ChannelType.GuildCategory, reason: '+live : classements' });
  c.category = cat.id;
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [F.ViewChannel] },
    { id: guild.members.me?.id || guild.client.user.id, allow: [F.ViewChannel, F.SendMessages, F.EmbedLinks, F.AttachFiles, F.ManageMessages] },
  ];
  for (const [kind, k] of Object.entries(KINDS)) {
    let ch = guild.channels.cache.get(c.channels[kind]);
    if (!ch) ch = guild.channels.cache.find(x => x.parentId === cat.id && x.name === k.channel && x.type === ChannelType.GuildText);
    if (!ch) ch = await guild.channels.create({ name: k.channel, type: ChannelType.GuildText, parent: cat.id, permissionOverwrites: overwrites, reason: '+live : classements' });
    c.channels[kind] = ch.id;
  }
  c.enabled = true;
  store.save();
  for (const kind of Object.keys(KINDS)) await renderChannel(guild, kind).catch(e => console.error('[live]', kind, e.message));
}

function stop(guildId) {
  const c = cfg(guildId);
  c.enabled = false;
  store.save();
}

// Supprime les salons et la catégorie créés par +live.
async function destroy(guild) {
  const c = cfg(guild.id);
  for (const kind of Object.keys(KINDS)) {
    const ch = guild.channels.cache.get(c.channels[kind]);
    if (ch) await ch.delete().catch(() => {});
    c.channels[kind] = null;
    c.messages[kind] = null;
    shown.delete(`${guild.id}:${kind}`);
    sentAt.delete(`${guild.id}:${kind}`);
  }
  const cat = guild.channels.cache.get(c.category);
  if (cat) await cat.delete().catch(() => {});
  c.category = null;
  c.enabled = false;
  store.save();
}

function background(guildId, kind, buffer, ext) {
  const c = cfg(guildId);
  c.bg = c.bg || {}; c.bgExt = c.bgExt || {};
  fs.mkdirSync(BG_DIR, { recursive: true });
  const old = c.bg[kind], oldExt = c.bgExt[kind];
  if (old && oldExt) fs.rmSync(path.join(BG_DIR, `${old}.${oldExt}`), { force: true });
  const token = `${kind}-${Date.now()}`;
  fs.writeFileSync(path.join(BG_DIR, `${token}.${ext}`), buffer);
  c.bg[kind] = token;
  c.bgExt[kind] = ext;
  store.save();
  return token;
}

function clearBackground(guildId, kind) {
  const c = cfg(guildId);
  const old = c.bg?.[kind], oldExt = c.bgExt?.[kind];
  if (old && oldExt) fs.rmSync(path.join(BG_DIR, `${old}.${oldExt}`), { force: true });
  if (c.bg) c.bg[kind] = null;
  if (c.bgExt) c.bgExt[kind] = null;
  store.save();
}

function setOpacity(guildId, kind, value) {
  const c = cfg(guildId);
  c.opacity = c.opacity || {};
  c.opacity[kind] = Math.max(0, Math.min(100, value));
  store.save();
}

module.exports = { KEY, KINDS, INTERVAL, MAX_BG, cfg, start, setup, stop, destroy, renderChannel, tickGuild, rows, background, clearBackground, setOpacity };
