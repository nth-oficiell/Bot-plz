// Classements en direct (+live) : une catégorie + 3 salons verrouillés dont l'image
// se met à jour toutes les 30 secondes (top vocal, top messages, top duos).
const fs = require('fs');
const path = require('path');
const { ChannelType, MessageFlags, PermissionFlagsBits: F, AttachmentBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, SectionBuilder, ThumbnailBuilder } = require('discord.js');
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
// Discord limite les modifications d'un message de plus d'une heure : à force, il ne s'actualisait plus.
// Passé cet âge, le classement part donc dans un message neuf (sans notification) et l'ancien est retiré.
const MAX_AGE = 50 * 60000;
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

// Les minutes restent affichées même après un jour de vocal : sans elles, l'image ne bougeait plus qu'une fois par heure.
function time(ms) {
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d ? `${d} j ${h % 24} h ${m % 60} min` : voicestats.fmt(ms);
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
    out.push({ name: people.map(p => p.name).join(' + '), people, amount, value: kind === 'msgs' ? `${amount.toLocaleString('fr-FR').replace(/\s/g, ' ')} msg` : time(amount) });
    if (out.length === 15) break;
  }
  return out;
}

const bgFile = (guildId, kind) => path.join(BG_DIR, `${guildId}-${kind}.img`);

async function renderChannel(guild, kind) {
  const c = cfg(guild.id), k = KINDS[kind];
  const ch = guild.channels.cache.get(c.channels[kind]);
  if (!ch) return;
  const data = await rows(guild, kind);
  const bg = [kind, 'all'].find(x => c.bg[x]);
  const opacity = c.opacity[kind] ?? c.opacity.all ?? OPACITY;
  const look = `${bg && c.bg[bg]}:${opacity}`;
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
  box.addTextDisplayComponents(td(`-# S’actualise tout seul, toutes les ${made?.moving ? 'minutes' : '30 secondes'} · dernier changement <t:${Math.floor(Date.now() / 1000)}:R>`));
  const payload = { components: [box], flags: V2, files: buf ? [new AttachmentBuilder(buf, { name })] : [], allowedMentions: { parse: [] } };

  // Un message d'avant les containers ne peut pas en devenir un : on le remplace aussi.
  if (msg?.flags.has(V2) && Date.now() - msg.createdTimestamp < MAX_AGE) await msg.edit({ ...payload, attachments: [] });
  else {
    const sent = await ch.send({ ...payload, flags: V2 | MessageFlags.SuppressNotifications });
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
async function create(guild) {
  const c = cfg(guild.id), me = guild.members.me;
  if (!me?.permissions.has(F.ManageChannels)) return { ok: false, error: 'Il me manque la permission « Gérer les salons ».' };
  const mine = [F.ViewChannel, F.SendMessages, F.AttachFiles, F.EmbedLinks, F.ReadMessageHistory];
  if (!me.permissions.has(mine)) return { ok: false, error: 'Il me manque une permission : voir les salons, envoyer des messages, joindre des fichiers, intégrer des liens ou voir les anciens messages.' };
  let category = guild.channels.cache.get(c.category);
  if (!category) category = await guild.channels.create({ name: CAT_NAME, type: ChannelType.GuildCategory });
  else if (category.name === OLD_CAT_NAME) await category.setName(CAT_NAME);
  c.category = category.id;
  const lock = { SendMessages: false, AddReactions: false, CreatePublicThreads: false, CreatePrivateThreads: false };
  const open = { ViewChannel: true, SendMessages: true, AttachFiles: true, EmbedLinks: true, ReadMessageHistory: true };
  for (const [kind, k] of Object.entries(KINDS)) {
    let ch = guild.channels.cache.get(c.channels[kind]);
    if (!ch) {
      ch = await guild.channels.create({ name: k.channel, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: Object.keys(lock).map(p => F[p]) }, { id: me.id, allow: mine },
      ] });
      c.channels[kind] = ch.id;
      c.messages[kind] = null;
    } else {
      await ch.permissionOverwrites.edit(me.id, open);
      await ch.permissionOverwrites.edit(guild.roles.everyone.id, lock);
    }
  }
  c.enabled = true;
  store.save();
  await tickGuild(guild);
  return { ok: true, channels: Object.keys(KINDS).map(kind => c.channels[kind]) };
}

function stop(guildId) {
  cfg(guildId).enabled = false;
  store.save();
}

// L'image est gardée sur le disque : un lien Discord cesse de marcher au bout d'un jour.
async function setBg(guildId, kind, url) {
  const c = cfg(guildId);
  if (!url) {
    for (const x of kind === 'all' ? ['all', ...Object.keys(KINDS)] : [kind]) { delete c.bg[x]; fs.rmSync(bgFile(guildId, x), { force: true }); }
    store.save();
    return { ok: true };
  }
  let buf;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok || Number(r.headers.get('content-length')) > MAX_BG) throw new Error();
    buf = Buffer.from(await r.arrayBuffer());
  } catch { return { ok: false, error: 'Je n’arrive pas à télécharger cette image (8 Mo maximum).' }; }
  if (gif.isGif(buf)) {
    try { gif.parse(buf); } catch { return { ok: false, error: 'Ce GIF est trop lourd ou abîmé. Essaie-en un plus court ou plus petit.' }; }
  }
  const png = buf[0] === 0x89 && buf[1] === 0x50, jpg = buf[0] === 0xff && buf[1] === 0xd8;
  if (buf.length > MAX_BG || (!png && !jpg && !gif.isGif(buf))) return { ok: false, error: 'Il me faut une image PNG, JPG ou un GIF animé, de 8 Mo maximum.' };
  fs.mkdirSync(BG_DIR, { recursive: true });
  fs.writeFileSync(bgFile(guildId, kind), buf);
  if (kind === 'all') for (const x of Object.keys(KINDS)) delete c.bg[x];
  c.bg[kind] = Date.now();
  store.save();
  return { ok: true };
}

// De 0 (fond invisible) à 100 (l'image telle quelle).
function setOpacity(guildId, kind, value) {
  const c = cfg(guildId);
  if (kind === 'all') c.opacity = {};
  c.opacity[kind] = Math.max(0, Math.min(100, Math.round(value)));
  store.save();
  return c.opacity[kind];
}

module.exports = { start, create, stop, setBg, setOpacity, cfg, KINDS, tickGuild, imageAvailable: img.available };
