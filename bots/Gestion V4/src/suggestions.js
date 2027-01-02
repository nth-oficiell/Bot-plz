const { MessageFlags } = require('discord.js');
const store = require('./store');
const { UserError } = require('./core');
const { fiche, note, quiet, btn, buttons, clean } = require('./kit');
const { brut } = require('./ui');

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
  if (item.status === 'pending') return '**État :** en attente';
  const reason = item.decisionReason ? `\n**Raison :** ${clean(item.decisionReason, 500)}` : '';
  return `**État :** ${item.status === 'accepted' ? 'acceptée' : 'refusée'}${reason}\n-# Par <@${item.decidedBy}>${item.decidedAt ? ` <t:${Math.floor(item.decidedAt / 1000)}:f>` : ''}`;
}

function renderItem(guild, item) {
  const { up, down } = counts(item);
  const pending = item.status === 'pending';
  const out = fiche({
    title: `Suggestion ${item.id}`,
    parts: [`${item.content}\n-# Proposée par <@${item.userId}>`, statusLine(item)],
    rows: [buttons(btn(`sgt_up:${guild.id}:${item.id}`, `Pour ${up}`, !pending), btn(`sgt_down:${guild.id}:${item.id}`, `Contre ${down}`, !pending))],
  });
  brut(out.components[0].components[2]); // le texte du membre, tel quel
  return out;
}

async function create(guild, author, content) {
  const cfg = config(guild.id);
  if (!cfg.enabled || !cfg.channelId) throw new UserError('Les suggestions ne sont pas réglées : un administrateur doit taper `+suggestionconfig #salon`.');
  const ch = guild.channels.cache.get(cfg.channelId) || await guild.channels.fetch(cfg.channelId).catch(() => null);
  if (!ch?.isTextBased()) throw new UserError('Le salon des suggestions est introuvable.');
  const id = cfg.counter + 1;
  setConfig(guild.id, { counter: id }); // pris avant l’envoi : deux suggestions à la fois n’ont pas le même numéro
  const item = { id, userId: author.id, userTag: author.tag, content: content.slice(0, 1500), status: 'pending', at: Date.now(), votes: {}, messageId: null, channelId: ch.id };
  const msg = await ch.send(renderItem(guild, item));
  item.messageId = msg.id;
  const now = config(guild.id);
  now.items.push(item);
  if (now.items.length > 200) now.items.splice(0, now.items.length - 200);
  save(guild.id, now);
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
  if (!interaction.guild || interaction.guildId !== m[2]) return interaction.reply(quiet(note('Cette suggestion vient d’un autre serveur.')));
  const cfg = config(interaction.guild.id);
  const item = cfg.items.find(x => x.id === Number(m[3]));
  if (!item) return interaction.reply(quiet(note('Cette suggestion n’existe plus.')));
  if (item.status !== 'pending') return interaction.reply(quiet(note('Cette suggestion est déjà traitée.')));
  const dir = m[1] === 'up' ? 1 : -1;
  item.votes ??= {};
  if (item.votes[interaction.user.id] === dir) delete item.votes[interaction.user.id];
  else item.votes[interaction.user.id] = dir;
  save(interaction.guild.id, cfg);
  return interaction.update(renderItem(interaction.guild, item));
}

module.exports = { KEY, config, save, setConfig, counts, renderItem, create, decide, onInteraction };
