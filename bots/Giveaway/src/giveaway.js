const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const botconfig = require('./botconfig');
const { card, note, error, success, linkRow } = require('./utils/v2');

const FILE = path.join(botconfig.dataDir(), 'giveaways.json');
const TICK_MS = 5000;
const KEEP_ENDED_MS = 30 * 24 * 3600 * 1000;
const NO_MENTIONS = { parse: [] };
const DEFAULT_TITLE = '🎉 **GIVEAWAY** 🎉';
const DEFAULT_EMOJI = '🎉';

// ---------- Stockage ----------

let db = null;
let dirty = false;
let saveTimer = null;

function newId() {
  return crypto.randomBytes(4).toString('hex');
}

function migrate(g) {
  const msg = g.messages || {};
  const desc = msg.inviteToParticipate || msg.inviteToParticipant || null;
  let reaction = DEFAULT_EMOJI;
  if (typeof g.reaction === 'string' && g.reaction) reaction = g.reaction;
  else if (g.reaction && g.reaction.name) {
    reaction = g.reaction.id
      ? `<${g.reaction.animated ? 'a' : ''}:${g.reaction.name}:${g.reaction.id}>`
      : g.reaction.name;
  }
  const host = typeof g.hostedBy === 'string' ? g.hostedBy.match(/\d{17,20}/) : null;
  return {
    id: String(g.messageId || newId()),
    guildId: g.guildId,
    channelId: g.channelId,
    messageId: g.messageId,
    hostId: host ? host[0] : null,
    showHost: !!host,
    prize: g.prize || 'Giveaway',
    title: typeof msg.giveaway === 'string' ? msg.giveaway : null,
    description: typeof desc === 'string' ? desc : null,
    emoji: reaction,
    mode: 'reaction',
    roleId: null,
    minAgeDays: 0,
    boostersOnly: false,
    winnersCount: Math.max(1, Number(g.winnerCount) || 1),
    endAt: Number(g.endAt) || Date.now() + 3600 * 1000,
    paused: false,
    ended: false,
    endedAt: null,
    participants: [],
    winners: Array.isArray(g.winnerIds) ? g.winnerIds.slice() : [],
    imposedId: null
  };
}

function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!dirty || !db) return;
  dirty = false;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[giveaway] sauvegarde impossible :', e.message);
  }
}

function save() {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 1000);
}

function saveNow() {
  dirty = true;
  flush();
}

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
flushHooks.add(flush);
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}

function load() {
  if (db) return db;
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (Array.isArray(parsed)) {
      // Ancien format (discord-giveaways) : on garde les giveaways en cours.
      db = { list: parsed.filter((g) => g && !g.ended && g.guildId && g.channelId && g.messageId).map(migrate) };
      saveNow();
    } else if (parsed && Array.isArray(parsed.list)) {
      db = { list: parsed.list };
    } else {
      db = { list: [] };
    }
  } catch {
    db = { list: [] };
  }
  return db;
}

const all = () => load().list;
const listForGuild = (guildId, filter) => all().filter((g) => g.guildId === guildId && (!filter || filter(g)));
const link = (gw) => `https://discord.com/channels/${gw.guildId}/${gw.channelId}/${gw.messageId}`;

// guildId : ne cherche que dans ce serveur (un serveur ne peut pas toucher aux giveaways d'un autre).
function find(ref, guildId) {
  const q = String(ref || '').trim().replace(/^.*\/channels\/\d+\/\d+\//, '');
  if (!q) return null;
  return all().find((g) => (g.id === q || String(g.messageId) === q) && (!guildId || g.guildId === String(guildId))) || null;
}

// ---------- Emoji ----------

function parseEmoji(str) {
  const s = String(str || '').trim();
  const custom = s.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) return { animated: !!custom[1], name: custom[2], id: custom[3] };
  if (/^\p{Extended_Pictographic}/u.test(s)) return { name: s };
  return null;
}

function emojiMatches(emoji, gwEmoji) {
  const parsed = parseEmoji(gwEmoji || DEFAULT_EMOJI);
  if (!parsed || !emoji) return false;
  if (parsed.id) return emoji.id === parsed.id;
  return emoji.name === parsed.name;
}

// ---------- Rendu ----------

function render(gw) {
  const emoji = gw.emoji || DEFAULT_EMOJI;
  const mode = gw.mode === 'button' ? 'button' : 'reaction';
  const maxAge = Math.max(0, Number(gw.minAgeDays) || 0);
  const defaultDesc = mode === 'button'
    ? 'Clique sur Participer pour tenter ta chance !'
    : `Réagis avec ${emoji} pour participer au giveaway !`;
  const prize = [`### ${gw.prize}`];
  if (!gw.ended) prize.push(gw.description || defaultDesc);

  const status = [];
  if (gw.ended) {
    const winners = Array.isArray(gw.winners) ? gw.winners : [];
    status.push(`**Gagnant${winners.length > 1 ? 's' : ''} :** ${winners.length ? winners.map((id) => `<@${id}>`).join(', ') : 'aucun'}`);
    status.push(`**Terminé :** <t:${Math.floor((gw.endedAt || Date.now()) / 1000)}:R>`);
  } else if (gw.paused) {
    status.push('**⏸️ En pause**');
  } else {
    status.push(`**Fin :** <t:${Math.floor(gw.endAt / 1000)}:R> (<t:${Math.floor(gw.endAt / 1000)}:f>)`);
  }
  status.push(`**Nombre de gagnants :** ${gw.winnersCount}`);
  status.push(`**Participants :** ${(gw.participants || []).length}`);
  if (!gw.ended) status.push(`**Participation :** ${mode === 'button' ? 'bouton Participer' : `réaction ${emoji}`}`);
  if (gw.showHost && gw.hostId) status.push(`**Organisé par :** <@${gw.hostId}>`);

  const rules = [];
  if (gw.roleId) rules.push(`· Avoir le rôle <@&${gw.roleId}>`);
  if (maxAge > 0) rules.push(`· Compte créé depuis au moins ${maxAge} jour${maxAge > 1 ? 's' : ''}`);
  if (gw.boostersOnly) rules.push('· Être booster du serveur');
  const bonusText = bonusLabel(gw.bonus);
  if (bonusText && !gw.ended) rules.push(`· Chances bonus : ${bonusText}`);

  const rows = [];
  if (!gw.ended && mode === 'button') {
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder()
      .setCustomId(`gw_join:${gw.id}`)
      .setStyle(gw.paused ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setEmoji(parseEmoji(emoji) || DEFAULT_EMOJI)
      .setLabel(gw.paused ? 'En pause' : 'Participer')
      .setDisabled(!!gw.paused)));
  }

  return card({
    title: gw.ended ? '🎉 **GIVEAWAY TERMINÉ** 🎉' : (gw.title || DEFAULT_TITLE),
    body: [prize.join('\n'), status.join('\n'), rules.length ? `**Conditions**\n${rules.join('\n')}` : null],
    rows,
    footer: `ID : ${gw.id}  ·  © Glow Bots`,
  });
}

// ---------- Conditions ----------

// Réglages du serveur faits depuis le site.
const confOf = (client, guildId) => client?.panelConf?.(guildId)?.gw || {};

function refusal(member, gw) {
  const conf = confOf(member?.client, gw.guildId);
  if ((conf.block || []).some((id) => member?.roles?.cache?.has(id))) return 'Un de tes rôles ne peut pas participer aux giveaways.';
  if (conf.joinDays && member?.joinedTimestamp && Date.now() - member.joinedTimestamp < conf.joinDays * 86400000) {
    return `Tu dois être sur le serveur depuis au moins ${conf.joinDays} jour${conf.joinDays > 1 ? 's' : ''} pour participer.`;
  }
  if (gw.roleId && !member?.roles?.cache?.has(gw.roleId)) return `Tu dois avoir le rôle <@&${gw.roleId}> pour participer.`;
  if (gw.boostersOnly && !member?.premiumSince) return 'Ce giveaway est réservé aux boosters du serveur.';
  const minAge = Math.max(0, Number(gw.minAgeDays) || 0);
  if (minAge > 0 && Date.now() - (member?.user?.createdTimestamp || 0) < minAge * 86400000) {
    return `Ton compte doit avoir au moins ${minAge} jour${minAge > 1 ? 's' : ''} pour participer.`;
  }
  return null;
}

function eligible(member, gw) {
  if (!member || member.user?.bot) return false;
  return !refusal(member, gw);
}

// ---------- Tirage ----------

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function getChannel(guild, id) {
  return guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
}

// Chances bonus : [{ roleId, entries }] (2 a 10 participations, 5 roles max). On garde le meilleur bonus du membre.
function cleanBonus(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const b of list) {
    const entries = Math.min(10, Math.max(1, parseInt(b?.entries, 10) || 1));
    if (!/^\d{5,25}$/.test(String(b?.roleId || '')) || entries < 2 || out.some((x) => x.roleId === String(b.roleId))) continue;
    out.push({ roleId: String(b.roleId), entries });
    if (out.length >= 5) break;
  }
  return out;
}

function bonusLabel(list) {
  return cleanBonus(list).map((b) => `<@&${b.roleId}> ×${b.entries}`).join(', ');
}

function weightOf(member, bonus) {
  let w = 1;
  for (const b of bonus) if (member?.roles?.cache?.has(b.roleId)) w = Math.max(w, b.entries);
  return w;
}

// Ordre de tirage pondere (Efraimidis-Spirakis) : cle = u^(1/poids), on trie par cle decroissante.
async function drawOrder(guild, gw, ids) {
  const bonus = cleanBonus(gw.bonus);
  if (!bonus.length) return shuffle(ids);
  const members = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const got = await guild.members.fetch({ user: chunk }).catch(() => null);
    if (got) for (const [id, m] of got) members.set(id, m);
  }
  return ids
    .map((id) => ({ id, key: Math.pow((crypto.randomInt(1, 2 ** 31) / 2 ** 31), 1 / weightOf(members.get(id), bonus)) }))
    .sort((a, b) => b.key - a.key)
    .map((x) => x.id);
}

async function pickWinners(guild, gw, count, exclude = []) {
  const winners = [];
  const ids = [...new Set(Array.isArray(gw.participants) ? gw.participants : [])];
  if (gw.imposedId && !exclude.includes(gw.imposedId)) {
    const forced = await guild.members.fetch(gw.imposedId).catch(() => null);
    if (forced) winners.push(forced.id);
  }
  for (const id of await drawOrder(guild, gw, ids.filter((id) => !exclude.includes(id) && id !== gw.imposedId))) {
    if (winners.length >= count) break;
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member) continue;
    if (winners.includes(id)) continue;
    if (!eligible(member, gw)) continue;
    winners.push(id);
  }
  return winners.slice(0, Math.max(1, count));
}

// Retourne null si le message ou les reactions sont illisibles (on garde alors la liste stockee).
async function fetchReactionUsers(guild, gw) {
  if (gw.mode !== 'reaction') return null;
  const channel = await getChannel(guild, gw.channelId);
  const msg = channel?.isTextBased?.() ? await channel.messages.fetch(gw.messageId).catch(() => null) : null;
  if (!msg) return null;
  const reaction = msg.reactions?.cache?.find((r) => emojiMatches(r.emoji, gw.emoji));
  if (!reaction) return [];
  const users = await reaction.users.fetch().catch(() => null);
  if (!users) return null;
  return [...users.values()].filter((u) => !u.bot).map((u) => u.id);
}

async function refreshMessage(guild, gw) {
  const channel = await getChannel(guild, gw.channelId);
  const msg = channel?.isTextBased?.() ? await channel.messages.fetch(gw.messageId).catch(() => null) : null;
  if (msg) await msg.edit(render(gw)).catch((e) => console.error('[giveaway] édition impossible :', e.message));
  return { channel, msg };
}

async function announce(guild, gw, winners, { reroll = false } = {}) {
  const channel = await getChannel(guild, gw.channelId);
  if (!channel?.isTextBased?.()) return;
  const conf = confOf(guild.client, guild.id);
  const names = winners.map((id) => `<@${id}>`).join(', ');
  const body = winners.length && conf.winText
    ? conf.winText.replace(/\{gagnants\}/gi, names).replace(/\{prix\}/gi, gw.prize).replace(/\{serveur\}/gi, guild.name)
    : winners.length
    ? `🎉 ${winners.map((id) => `<@${id}>`).join(', ')}, ${winners.length > 1 ? 'vous remportez' : 'tu remportes'} **${gw.prize}**.`
    : `Aucun gagnant pour **${gw.prize}** : pas assez de participants valides.`;
  await channel.send({
    ...card({
      title: winners.length ? (reroll ? 'Nouveau tirage' : 'Félicitations !') : 'Giveaway terminé',
      body,
      rows: gw.messageId ? [linkRow('Voir le giveaway', link(gw))] : [],
    }),
    allowedMentions: { parse: [], users: winners }
  }).catch((e) => console.error('[giveaway] annonce impossible :', e.message));
  if (!conf.dm) return;
  for (const id of winners) {
    const m = await guild.members.fetch(id).catch(() => null);
    await m?.send(card({ title: 'Tu as gagné !', body: `Tu remportes **${gw.prize}** sur **${guild.name}**.${conf.dmText ? `\n${conf.dmText}` : ''}`, rows: gw.messageId ? [linkRow('Voir le giveaway', link(gw))] : [] })).catch(() => {});
  }
}

const running = new Set();

async function endGiveaway(client, gw) {
  if (!gw) throw new Error('Giveaway introuvable.');
  if (gw.ended) throw new Error('Ce giveaway est déjà terminé.');
  if (running.has(gw.id)) throw new Error('Ce giveaway est en cours de traitement, réessaye dans un instant.');
  const guild = client.guilds.cache.get(gw.guildId);
  if (!guild) throw new Error('Serveur introuvable.');
  running.add(gw.id);
  try {
    if (gw.mode === 'reaction') {
      // La liste des reactions sur le message fait foi (meme si le bot a manque des evenements).
      const ids = await fetchReactionUsers(guild, gw);
      if (Array.isArray(ids)) gw.participants = [...new Set(ids)];
    }
    gw.ended = true;
    gw.paused = false;
    gw.endedAt = Date.now();
    gw.winners = await pickWinners(guild, gw, Math.max(1, Number(gw.winnersCount) || 1));
    saveNow();
    await refreshMessage(guild, gw);
    await announce(guild, gw, gw.winners);
    return gw.winners;
  } finally {
    running.delete(gw.id);
  }
}

async function reroll(client, gw, count) {
  if (!gw) throw new Error('Giveaway introuvable.');
  if (!gw.ended) throw new Error("Ce giveaway n'est pas encore terminé.");
  const guild = client.guilds.cache.get(gw.guildId);
  if (!guild) throw new Error('Serveur introuvable.');
  const channel = await getChannel(guild, gw.channelId);
  if (!channel?.isTextBased?.()) throw new Error('Salon du giveaway introuvable.');
  const n = Math.max(1, Math.min(parseInt(count, 10) || Number(gw.winnersCount) || 1, 20));
  const winners = await pickWinners(guild, gw, n, Array.isArray(gw.winners) ? gw.winners : []);
  if (!winners.length) {
    await channel.send(error(`Impossible de retirer au sort pour **${gw.prize}** : aucun autre participant valide.`)).catch(() => {});
    return [];
  }
  gw.winners = winners;
  saveNow();
  await refreshMessage(guild, gw);
  await announce(guild, gw, winners, { reroll: true });
  return winners;
}

async function pause(client, gw) {
  if (!gw) throw new Error('Giveaway introuvable.');
  if (gw.ended) throw new Error('Ce giveaway est déjà terminé.');
  if (gw.paused) throw new Error('Ce giveaway est déjà en pause.');
  gw.paused = true;
  gw.remaining = Math.max(0, gw.endAt - Date.now());
  saveNow();
  const guild = client.guilds.cache.get(gw.guildId);
  if (guild) await refreshMessage(guild, gw);
}

async function unpause(client, gw) {
  if (!gw) throw new Error('Giveaway introuvable.');
  if (gw.ended) throw new Error('Ce giveaway est déjà terminé.');
  if (!gw.paused) throw new Error("Ce giveaway n'est pas en pause.");
  gw.paused = false;
  gw.endAt = Date.now() + (gw.remaining || 0);
  delete gw.remaining;
  saveNow();
  const guild = client.guilds.cache.get(gw.guildId);
  if (guild) await refreshMessage(guild, gw);
}

async function create(client, guild, user, opts = {}) {
  const channel = opts.channel;
  const mode = opts.mode === 'button' ? 'button' : 'reaction';
  const emoji = opts.emoji || DEFAULT_EMOJI;
  const parsed = parseEmoji(emoji);
  if (!parsed) throw new Error("Emoji invalide. Utilise un emoji classique ou un emoji personnalisé du serveur.");
  if (parsed.id && !guild.emojis.cache.has(parsed.id)) throw new Error("Cet emoji personnalisé n'appartient pas à ce serveur.");
  const gw = {
    id: newId(),
    guildId: guild.id,
    channelId: channel.id,
    messageId: null,
    hostId: opts.hostId || user.id,
    showHost: !!opts.showHost,
    prize: String(opts.prize || '').trim(),
    title: opts.title ? String(opts.title) : null,
    description: opts.description ? String(opts.description) : null,
    emoji,
    mode,
    roleId: opts.roleId || null,
    minAgeDays: Math.max(0, parseInt(opts.minAgeDays, 10) || 0),
    boostersOnly: !!opts.boostersOnly,
    bonus: cleanBonus(opts.bonus),
    winnersCount: Math.max(1, parseInt(opts.winnersCount, 10) || 1),
    endAt: Date.now() + (Number(opts.durationMs) > 0 ? Number(opts.durationMs) : 12 * 3600 * 1000),
    paused: false,
    ended: false,
    endedAt: null,
    participants: [],
    winners: [],
    imposedId: opts.imposedId || null
  };
  const sent = await channel.send(render(gw));
  gw.messageId = sent.id;
  if (mode === 'reaction') {
    try {
      await sent.react(gw.emoji);
    } catch {
      await sent.delete().catch(() => {});
      throw new Error("Le bot n'a pas pu réagir avec cet emoji dans ce salon.");
    }
  }
  all().push(gw);
  saveNow();
  start(client);
  const { ping } = confOf(client, guild.id);
  if (ping && guild.roles.cache.has(ping)) await channel.send({ content: `<@&${ping}>`, allowedMentions: { roles: [ping] } }).catch(() => {});
  return gw;
}

// ---------- Planificateur ----------

async function tick(client) {
  const now = Date.now();
  const d = load();
  const before = d.list.length;
  d.list = d.list.filter((g) => !(g.ended && g.endedAt && now - g.endedAt > KEEP_ENDED_MS));
  if (d.list.length !== before) save();
  for (const gw of d.list) {
    if (!gw.ended && !gw.paused && gw.endAt <= now) {
      await endGiveaway(client, gw).catch((e) => console.error('[giveaway] fin impossible :', e.message));
    }
  }
}

let timer = null;
function start(client) {
  if (timer) return;
  timer = setInterval(() => tick(client).catch((e) => console.error('[giveaway]', e)), TICK_MS);
  setTimeout(() => tick(client).catch((e) => console.error('[giveaway]', e)), 3000);
}

// ---------- Bouton « Participer » ----------

const reply = (interaction, body) => interaction.reply(error(body, { ephemeral: true })).catch(() => {});

async function onInteraction(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith('gw_join:')) return false;
  if (!interaction.guildId) { await reply(interaction, 'Ce giveaway est introuvable.'); return true; }
  const gw = all().find((g) => g.id === interaction.customId.split(':')[1]);
  if (!gw) { await reply(interaction, 'Ce giveaway est introuvable.'); return true; }
  if (gw.ended) { await reply(interaction, 'Ce giveaway est terminé.'); return true; }
  if (gw.paused) { await reply(interaction, 'Ce giveaway est en pause.'); return true; }
  if (gw.mode !== 'button') { await reply(interaction, 'Ce giveaway se fait par réaction, pas avec le bouton.'); return true; }
  let member = interaction.member;
  if (!member?.roles?.cache) member = await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
  const why = refusal(member, gw);
  if (why) { await reply(interaction, why); return true; }
  gw.participants ??= [];
  const idx = gw.participants.indexOf(interaction.user.id);
  const joined = idx === -1;
  if (joined) gw.participants.push(interaction.user.id);
  else gw.participants.splice(idx, 1);
  save();
  await interaction.update(render(gw)).catch((e) => console.error('[giveaway] édition impossible :', e.message));
  await interaction.followUp(joined
    ? success('Participation enregistrée', 'Bonne chance ! Clique à nouveau pour te retirer.', { ephemeral: true })
    : note('Tu ne participes plus à ce giveaway.', { ephemeral: true })).catch(() => {});
  return true;
}

// ---------- Réactions ----------

async function onReaction(reaction, user, added) {
  if (!reaction?.message?.id || !user?.id) return false;
  const gw = all().find((g) => g.messageId === reaction.message.id);
  if (!gw || gw.ended || gw.mode !== 'reaction') return false;
  if (user.id === reaction.client?.user?.id) return false;
  if (user.partial) user = await user.fetch().catch(() => user);
  if (user.bot) return false;
  if (!emojiMatches(reaction.emoji, gw.emoji)) return false;
  gw.participants ??= [];
  const idx = gw.participants.indexOf(user.id);
  if (added && idx === -1) { gw.participants.push(user.id); save(); }
  else if (!added && idx !== -1) { gw.participants.splice(idx, 1); save(); }
  return true;
}

module.exports = {
  DEFAULT_TITLE, DEFAULT_EMOJI, NO_MENTIONS,
  listForGuild, find, link, parseEmoji, render, eligible, refusal, cleanBonus, bonusLabel,
  create, endGiveaway, reroll, pause, unpause, start, onInteraction, onReaction, tick
};
