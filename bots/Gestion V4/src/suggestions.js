const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const store = require('./store');
const { payload, COLORS, UserError } = require('./core');

const KEY = 'suggestions';

function config(guildId) {
  const raw = store.peek(guildId, KEY) || {};
  return { channelId: raw.channelId || null, enabled: !!raw.enabled, counter: raw.counter || 0, items: Array.isArray(raw.items) ? raw.items : [] };
}

function save(guildId, cfg) {
  store.set(guildId, KEY, cfg);
}

function setConfig(guildId, patch) {
  const cfg = { ...config(guildId), ...patch };
  save(guildId, cfg);
  return cfg;
}

function counts(item) {
  let up = 0, down = 0;
  for (const v of Object.values(item.votes || {})) { if (v === 1) up++; else if (v === -1) down++; }
  return { up, down };
}

function statusLine(item) {
  if (item.status === 'accepted') return `\n\n**Statut :** ✅ acceptée par <@${item.decidedBy}>${item.decisionReason ? ` — ${item.decisionReason}` : ''}`;
  if (item.status === 'refused') return `\n\n**Statut :** ❌ refusée par <@${item.decidedBy}>${item.decisionReason ? ` — ${item.decisionReason}` : ''}`;
  return '\n\n**Statut :** en attente';
}

function renderItem(guild, item) {
  const { up, down } = counts(item);
  const pending = item.status === 'pending';
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`sgt_up:${guild.id}:${item.id}`).setEmoji('👍').setLabel(String(up)).setStyle(ButtonStyle.Secondary).setDisabled(!pending),
    new ButtonBuilder().setCustomId(`sgt_down:${guild.id}:${item.id}`).setEmoji('👎').setLabel(String(down)).setStyle(ButtonStyle.Secondary).setDisabled(!pending)
  );
  return payload({
    title: `Suggestion #${item.id}`,
    body: `${item.content}${statusLine(item)}`,
    color: item.status === 'accepted' ? COLORS.green : item.status === 'refused' ? COLORS.red : COLORS.blue,
    rows: [row],
    footer: `Proposée par ${item.userTag || item.userId}`
  });
}

async function create(guild, author, content) {
  const cfg = config(guild.id);
  if (!cfg.enabled || !cfg.channelId) throw new UserError("Les suggestions ne sont pas configurées. Un administrateur doit lancer `+suggestionconfig #salon`.");
  const ch = guild.channels.cache.get(cfg.channelId) || await guild.channels.fetch(cfg.channelId).catch(() => null);
  if (!ch?.isTextBased()) throw new UserError('Le salon des suggestions est introuvable.');
  const id = cfg.counter + 1;
  const item = { id, userId: author.id, userTag: author.tag, content: content.slice(0, 1500), status: 'pending', at: Date.now(), votes: {}, messageId: null, channelId: ch.id };
  const msg = await ch.send(renderItem(guild, item));
  item.messageId = msg.id;
  cfg.counter = id;
  cfg.items.push(item);
  if (cfg.items.length > 200) cfg.items.splice(0, cfg.items.length - 200);
  save(guild.id, cfg);
  return { item, channel: ch };
}

async function decide(guild, id, status, by, reason) {
  const cfg = config(guild.id);
  const item = cfg.items.find(x => x.id === id);
  if (!item) throw new UserError(`Suggestion #${id} introuvable.`);
  if (item.status !== 'pending') throw new UserError(`La suggestion #${id} a déjà été traitée.`);
  item.status = status;
  item.decidedBy = by.id;
  item.decidedAt = Date.now();
  item.decisionReason = reason || '';
  save(guild.id, cfg);
  const ch = guild.channels.cache.get(item.channelId || cfg.channelId);
  if (ch?.isTextBased() && item.messageId) {
    const msg = await ch.messages.fetch(item.messageId).catch(() => null);
    if (msg) await msg.edit({ ...renderItem(guild, item), flags: MessageFlags.IsComponentsV2 }).catch(() => {});
  }
  return item;
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  const m = cid.match(/^sgt_(up|down):(\d{17,20}):(\d+)$/);
  if (!m) return;
  if (!interaction.guild || interaction.guildId !== m[2]) return interaction.reply(payload({ title: 'Suggestion', body: 'Ce bouton ne correspond pas à ce serveur.', color: COLORS.red, ephemeral: true }));
  const cfg = config(interaction.guild.id);
  const item = cfg.items.find(x => x.id === Number(m[3]));
  if (!item) return interaction.reply(payload({ title: 'Suggestion', body: 'Suggestion introuvable.', color: COLORS.red, ephemeral: true }));
  if (item.status !== 'pending') return interaction.reply(payload({ title: 'Suggestion', body: 'Cette suggestion est déjà traitée.', color: COLORS.blue, ephemeral: true }));
  const dir = m[1] === 'up' ? 1 : -1;
  item.votes ??= {};
  if (item.votes[interaction.user.id] === dir) delete item.votes[interaction.user.id];
  else item.votes[interaction.user.id] = dir;
  save(interaction.guild.id, cfg);
  return interaction.update(renderItem(interaction.guild, item));
}

module.exports = { KEY, config, save, setConfig, counts, renderItem, create, decide, onInteraction };
