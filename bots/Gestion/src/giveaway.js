const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } = require('discord.js');
const store = require('./store');
const { td, sep, V2, ContainerBuilder, card } = require('./ui');

const KEY = 'giveaways';
const TICK_MS = 5000;
const KEEP_ENDED_MS = 30 * 24 * 3600 * 1000;
const NO_MENTIONS = { parse: [] };

const running = new Set();
let timer = null;
let saveTimer = null;

// ---------- Stockage ----------

function data(guildId) {
  let d = store.peek(guildId, KEY);
  if (!d || !Array.isArray(d.list)) {
    d = { list: [] };
    store.set(guildId, KEY, d);
  }
  return d;
}

const list = (guildId) => data(guildId).list;

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; store.save(); }, 2000);
}

function find(guildId, ref) {
  const q = String(ref || '').trim();
  if (!q) return null;
  const digits = q.match(/(\d{5,20})\D*$/)?.[1];
  return list(guildId).find((g) => g.id === q || g.messageId === q || (digits && g.messageId === digits)) || null;
}

const link = (gw) => `https://discord.com/channels/${gw.guildId}/${gw.channelId}/${gw.messageId}`;
const newId = () => crypto.randomBytes(4).toString('hex');
const ts = (ms) => Math.floor(ms / 1000);

// ---------- Rendu (aucune couleur d'accent) ----------

const DEFAULT_TITLE = '🎉 **GIVEAWAY** 🎉';
const DEFAULT_EMOJI = '🎉';

function parseEmoji(str) {
  const s = String(str || '').trim();
  const custom = s.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) return { animated: !!custom[1], name: custom[2], id: custom[3] };
  if (/^\p{Extended_Pictographic}/u.test(s)) return { name: s };
  return null;
}

function render(gw) {
  const emoji = gw.emoji || DEFAULT_EMOJI;
  const c = new ContainerBuilder();
  c.addTextDisplayComponents(td(`## ${gw.ended ? '🎉 **GIVEAWAY TERMINÉ** 🎉' : (gw.title || DEFAULT_TITLE)}`));
  c.addSeparatorComponents(sep());

  const lines = [`**Lot :** ${gw.prize}`];
  if (!gw.ended) lines.push(gw.description || `Clique sur ${emoji} pour participer au giveaway !`);
  lines.push('');
  if (gw.ended) {
    lines.push(`**Terminé :** <t:${ts(gw.endedAt)}:R>`);
    lines.push(`**Gagnant${gw.winners.length > 1 ? 's' : ''} :** ${gw.winners.length ? gw.winners.map((id) => `<@${id}>`).join(', ') : 'aucun'}`);
  } else if (gw.paused) {
    lines.push('**⏸️ En pause**');
  } else {
    lines.push(`**Fin :** <t:${ts(gw.endAt)}:R> (<t:${ts(gw.endAt)}:f>)`);
  }
  if (gw.showHost) lines.push(`**Organisé par :** <@${gw.hostId}>`);
  lines.push(`**Nombre de gagnants :** ${gw.winnersCount}`);
  lines.push(`**Participants :** ${gw.participants.length}`);
  if (gw.roleId) lines.push(`**Rôle requis :** <@&${gw.roleId}>`);
  if (gw.needVoice) lines.push('**Condition :** être en vocal au moment du tirage');
  if (gw.statusText) lines.push(`**Condition :** avoir « ${gw.statusText} » dans son statut`);
  c.addTextDisplayComponents(td(lines.join('\n')));

  if (!gw.ended) {
    const button = new ButtonBuilder()
      .setCustomId(`gw_join:${gw.id}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(parseEmoji(emoji) || DEFAULT_EMOJI)
      .setLabel(gw.paused ? 'En pause' : 'Participer')
      .setDisabled(!!gw.paused);
    c.addActionRowComponents(new ActionRowBuilder().addComponents(button));
  }
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(td(`-# ID : ${gw.id}`));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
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

// Conditions d'un giveaway : rôle, être en vocal, statut personnalisé qui contient un texte.
// Renvoie la liste des conditions non remplies (vide = tout est bon).
function failed(member, gw) {
  const out = [];
  if (!member) return ['n’est plus sur le serveur'];
  if (gw.roleId && !member.roles.cache.has(gw.roleId)) out.push(`n’a pas le rôle <@&${gw.roleId}>`);
  if (gw.needVoice && !member.voice?.channelId) out.push('n’est pas en vocal');
  if (gw.statusText) {
    const st = (member.presence?.activities || []).find(a => a.type === 4)?.state || '';
    if (!st.toLowerCase().includes(gw.statusText.toLowerCase())) out.push(`n’a pas « ${gw.statusText} » dans son statut`);
  }
  return out;
}

async function pickWinners(guild, gw, count, exclude = []) {
  const winners = [];
  if (gw.imposedId && !exclude.includes(gw.imposedId)) {
    const forced = await guild.members.fetch(gw.imposedId).catch(() => null);
    if (forced) winners.push(forced.id);
  }
  for (const id of shuffle(gw.participants.filter((p) => !exclude.includes(p) && !winners.includes(p)))) {
    if (winners.length >= count) break;
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member || member.user.bot) continue;
    if (failed(member, gw).length) continue;
    winners.push(id);
  }
  return winners;
}

async function getChannel(guild, id) {
  return guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
}

async function refreshMessage(guild, gw) {
  const channel = await getChannel(guild, gw.channelId);
  const msg = channel?.isTextBased() ? await channel.messages.fetch(gw.messageId).catch(() => null) : null;
  if (msg) await msg.edit(render(gw)).catch((e) => console.error('[giveaway] édition impossible :', e.message));
  return { channel, msg };
}

function announce(channel, gw, winners, { reroll = false } = {}) {
  const text = winners.length
    ? `${reroll ? 'Nouveau tirage : ' : 'Félicitations '}${winners.map((id) => `<@${id}>`).join(', ')} ! ${winners.length > 1 ? 'Vous remportez' : 'Tu remportes'} **${gw.prize}**.`
    : `Aucun gagnant pour **${gw.prize}** : pas assez de participants valides.`;
  return channel.send({
    components: [card(null, [`## ${reroll ? 'Giveaway : nouveau tirage' : 'Giveaway terminé'}`, text])], flags: V2,
    allowedMentions: { parse: [], users: winners },
    reply: { messageReference: gw.messageId, failIfNotExists: false }
  }).catch((e) => console.error('[giveaway] annonce impossible :', e.message));
}

async function endGiveaway(client, gw) {
  if (gw.ended || running.has(gw.id)) return false;
  const guild = client.guilds.cache.get(gw.guildId);
  if (!guild) return false;
  running.add(gw.id);
  try {
    gw.ended = true;
    gw.paused = false;
    gw.endedAt = Date.now();
    gw.winners = await pickWinners(guild, gw, gw.winnersCount);
    store.save();
    const { channel } = await refreshMessage(guild, gw);
    if (channel?.isTextBased()) await announce(channel, gw, gw.winners);
    return true;
  } finally {
    running.delete(gw.id);
  }
}

async function reroll(client, gw, count) {
  const guild = client.guilds.cache.get(gw.guildId);
  if (!guild) throw new Error('Serveur introuvable.');
  const n = Math.max(1, Math.min(count || gw.winnersCount, 20));
  const winners = await pickWinners(guild, gw, n, gw.winners);
  const channel = await getChannel(guild, gw.channelId);
  if (!channel?.isTextBased()) throw new Error('Salon du giveaway introuvable.');
  if (!winners.length) {
    await channel.send({
      components: [card(null, ['## Giveaway', `Impossible de retirer au sort pour **${gw.prize}** : aucun autre participant valide.`])], flags: V2,
      allowedMentions: NO_MENTIONS,
      reply: { messageReference: gw.messageId, failIfNotExists: false }
    }).catch(() => {});
    return winners;
  }
  gw.winners = winners;
  store.save();
  await refreshMessage(guild, gw);
  await announce(channel, gw, winners, { reroll: true });
  return winners;
}

async function pause(client, gw) {
  if (gw.ended) throw new Error('Ce giveaway est déjà terminé.');
  if (gw.paused) throw new Error('Ce giveaway est déjà en pause.');
  gw.paused = true;
  gw.remaining = Math.max(0, gw.endAt - Date.now());
  store.save();
  const guild = client.guilds.cache.get(gw.guildId);
  if (guild) await refreshMessage(guild, gw);
}

async function unpause(client, gw) {
  if (gw.ended) throw new Error('Ce giveaway est déjà terminé.');
  if (!gw.paused) throw new Error("Ce giveaway n'est pas en pause.");
  gw.paused = false;
  gw.endAt = Date.now() + (gw.remaining || 0);
  delete gw.remaining;
  store.save();
  const guild = client.guilds.cache.get(gw.guildId);
  if (guild) await refreshMessage(guild, gw);
}

async function create(i, { channel, prize, durationMs, winnersCount, roleId, title, description, emoji, showHost, imposedId, needVoice, statusText }) {
  const gw = {
    id: newId(),
    guildId: i.guildId,
    channelId: channel.id,
    messageId: null,
    hostId: i.user.id,
    prize,
    winnersCount,
    roleId: roleId || null,
    needVoice: !!needVoice,
    statusText: statusText || null,
    title: title || null,
    description: description || null,
    emoji: emoji || null,
    showHost: !!showHost,
    imposedId: imposedId || null,
    endAt: Date.now() + durationMs,
    paused: false,
    ended: false,
    participants: [],
    winners: []
  };
  const sent = await channel.send(render(gw));
  gw.messageId = sent.id;
  list(i.guildId).push(gw);
  // Écrit tout de suite : un redémarrage juste après la création ne doit pas faire disparaître le giveaway.
  store.save();
  store.flush();
  start(i.client);
  return gw;
}

// ---------- Planificateur ----------

async function tick(client) {
  const now = Date.now();
  for (const gid of store.guildsWith(KEY)) {
    const d = store.peek(gid, KEY);
    if (!d?.list) continue;
    const before = d.list.length;
    d.list = d.list.filter((g) => !(g.ended && now - g.endedAt > KEEP_ENDED_MS));
    if (d.list.length !== before) saveSoon();
    for (const gw of d.list) {
      if (!gw.ended && !gw.paused && gw.endAt <= now) {
        await endGiveaway(client, gw).catch((e) => console.error('[giveaway] fin impossible :', e));
      }
    }
  }
}

function start(client) {
  if (timer) return;
  const mine = timer = setInterval(() => {
    if (!client.token || client.ws?.destroyed) return clearInterval(mine); // bot arrêté ou relancé
    tick(client).catch((e) => console.error('[giveaway]', e));
  }, TICK_MS);
  setTimeout(() => tick(client).catch((e) => console.error('[giveaway]', e)), 3000);
}

// ---------- Bouton « Participer » ----------

const reply = (interaction, content) =>
  interaction.reply({ components: [card(null, [content])], flags: V2 | MessageFlags.Ephemeral, allowedMentions: NO_MENTIONS }).catch(() => {});

// +check : les gagnants respectent-ils encore les conditions ?
async function checkView(guild, gw, note) {
  const rows = [];
  const bad = [];
  for (const id of gw.winners) {
    const m = await guild.members.fetch({ user: id, withPresences: true }).catch(() => guild.members.cache.get(id) || null);
    const f = failed(m, gw);
    if (f.length) bad.push(id);
    rows.push(f.length ? `<@${id}> : ne respecte pas (${f.join(', ')})` : `<@${id}> : respecte les conditions`);
  }
  const conds = [gw.roleId ? `rôle <@&${gw.roleId}>` : null, gw.needVoice ? 'être en vocal' : null, gw.statusText ? `« ${gw.statusText} » dans le statut` : null].filter(Boolean);
  const c = new ContainerBuilder();
  c.addTextDisplayComponents(td(`## ${require('./icons')('Vérification des gagnants du giveaway')}`));
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(td([
    `**Lot :** ${gw.prize}`,
    `**Conditions :** ${conds.length ? conds.join(', ') : 'aucune'}`,
    '',
    gw.winners.length ? rows.join('\n') : 'Aucun gagnant pour l’instant.',
  ].join('\n')));
  if (bad.length) c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`gw_fix:${gw.id}`).setStyle(ButtonStyle.Danger).setLabel(`Retirer et remplacer ${bad.length} gagnant${bad.length > 1 ? 's' : ''}`),
    new ButtonBuilder().setCustomId(`gw_chk:${gw.id}`).setStyle(ButtonStyle.Secondary).setLabel('Revérifier')));
  else if (gw.winners.length) c.addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`gw_chk:${gw.id}`).setStyle(ButtonStyle.Secondary).setLabel('Revérifier')));
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(td(`-# ${note || `ID : ${gw.id}`}`));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

// Retrouve un giveaway par son ID, l'ID de son message ou le message qui porte le bouton.
// S'il n'est pas dans la liste en mémoire (bot redémarré, autre copie du bot), relit le fichier enregistré.
function forButton(guildId, ref, messageId) {
  const match = (g) => g && (g.id === ref || g.messageId === ref || (messageId && g.messageId === messageId));
  const found = list(guildId).find(match);
  if (found) return found;
  const saved = store.reread()?.[guildId]?.[KEY]?.list?.find(match);
  if (!saved) return null;
  data(guildId).list.push(saved);
  return saved;
}

async function onInteraction(interaction) {
  if (interaction.isButton() && /^gw_(fix|chk):/.test(interaction.customId)) {
    const [kind, gid] = interaction.customId.split(':');
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) { await reply(interaction, 'Il faut la permission « Gérer les messages ».'); return true; }
    const gw = forButton(interaction.guildId, gid);
    if (!gw) { await reply(interaction, 'Ce giveaway est introuvable.'); return true; }
    await interaction.deferUpdate().catch(() => {});
    let note;
    if (kind === 'gw_fix') {
      const bad = [];
      for (const id of gw.winners) {
        const m = await interaction.guild.members.fetch({ user: id, withPresences: true }).catch(() => null);
        if (failed(m, gw).length) bad.push(id);
      }
      const fresh = await replaceWinners(interaction.client, gw, bad);
      note = `${bad.length} gagnant${bad.length > 1 ? 's' : ''} retiré${bad.length > 1 ? 's' : ''}, ${fresh.length} nouveau${fresh.length > 1 ? 'x' : ''} tiré${fresh.length > 1 ? 's' : ''}.`;
    }
    await interaction.editReply(await checkView(interaction.guild, gw, note)).catch(() => {});
    return true;
  }
  if (!interaction.isButton() || !interaction.customId.startsWith('gw_join:')) return false;
  if (!interaction.guildId) return true;
  const gw = forButton(interaction.guildId, interaction.customId.split(':')[1], interaction.message?.id);
  if (!gw) { await reply(interaction, 'Ce giveaway est introuvable.'); return true; }
  if (gw.ended) { await reply(interaction, 'Ce giveaway est terminé.'); return true; }
  if (gw.paused) { await reply(interaction, 'Ce giveaway est en pause.'); return true; }
  if (gw.roleId && !interaction.member?.roles?.cache?.has(gw.roleId)) {
    await reply(interaction, `Tu dois avoir le rôle <@&${gw.roleId}> pour participer.`);
    return true;
  }
  const idx = gw.participants.indexOf(interaction.user.id);
  const joined = idx === -1;
  if (joined) gw.participants.push(interaction.user.id);
  else gw.participants.splice(idx, 1);
  saveSoon();
  await interaction.update(render(gw)).catch((e) => console.error('[giveaway]', e.message));
  await interaction.followUp({
    components: [card(null, [joined ? 'Ta participation est enregistrée. Clique à nouveau pour te retirer.' : 'Tu ne participes plus à ce giveaway.'])],
    flags: V2 | MessageFlags.Ephemeral
  }).catch(() => {});
  return true;
}

// Remplace seulement les gagnants qui ne remplissent plus les conditions.
async function replaceWinners(client, gw, bad) {
  const guild = client.guilds.cache.get(gw.guildId);
  if (!guild) return [];
  const keep = gw.winners.filter(id => !bad.includes(id));
  const fresh = await pickWinners(guild, { ...gw, imposedId: null }, bad.length, [...gw.winners]);
  gw.winners = [...keep, ...fresh];
  store.save();
  await refreshMessage(guild, gw).catch(() => {});
  const channel = await getChannel(guild, gw.channelId);
  if (fresh.length && channel?.isTextBased()) await announce(channel, gw, fresh, { reroll: true });
  return fresh;
}

module.exports = {
  failed, replaceWinners, checkView,
  list, find, link, render, parseEmoji, create, endGiveaway, reroll, pause, unpause, start, onInteraction
};
