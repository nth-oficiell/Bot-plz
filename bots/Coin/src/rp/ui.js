const {
  MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');
const shop = require('./shop.json');
const { icon } = require('../emojis');

const V2 = MessageFlags.IsComponentsV2;
const EPHEMERAL = V2 | MessageFlags.Ephemeral;
const text = c => new TextDisplayBuilder().setContent(String(c).slice(0, 3900));

// Container sans couleur : titre, texte, puis rangées de boutons / menus
function box(title, body, rows = []) {
  const c = new ContainerBuilder()
    .addTextDisplayComponents(text(`## ${icon(title === 'Erreur' || title === 'Refusé' ? 'error' : 'coin')}${title}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text(body));
  if (rows.length) c.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(...rows);
  return c;
}
const view = (title, body, rows, pings = []) =>
  ({ components: [box(title, body, rows)], flags: V2, allowedMentions: { users: pings } });
const send = (message, title, body, rows, pings) => message.reply(view(title, body, rows, pings));
const whisper = (i, title, body) => {
  const payload = { components: [box(title, body)], flags: EPHEMERAL, allowedMentions: { parse: [] } };
  return i.deferred || i.replied ? i.followUp(payload) : i.reply(payload);
};
const button = (id, label, style = ButtonStyle.Secondary, disabled = false) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
const row = (...items) => new ActionRowBuilder().addComponents(...items);

const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const stamp = ms => `<t:${Math.ceil(ms / 1000)}:R>`;
const amountOf = (raw, max) => (raw === 'all' ? max : /^\d+$/.test(raw ?? '') ? Number(raw) : 0);
const cap = s => s[0].toUpperCase() + s.slice(1);

// Collecteur sur un message : les erreurs ne font jamais tomber le bot
function listen(msg, time, onClick, onEnd) {
  const collector = msg.createMessageComponentCollector({ time });
  collector.on('collect', async i => {
    try { await onClick(i, collector); } catch (e) { if (e?.code !== 10062) console.error('[rp]', e); }
  });
  collector.on('end', async (_, reason) => {
    try { await onEnd?.(reason); } catch (e) { if (e?.code !== 10008) console.error('[rp]', e); }
  });
  return collector;
}

module.exports = { shop, V2, box, view, send, whisper, button, row, rand, stamp, amountOf, cap, listen, ButtonStyle };
