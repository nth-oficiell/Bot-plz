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
// Les noms de shop.json servent de clés dans les comptes : les accents ne sont ajoutés qu’à l’affichage.
const ACCENTS = { cinema: 'cinéma', hopital: 'hôpital', coffrefort: 'coffre-fort' };
const cap = s => { const t = Object.hasOwn(ACCENTS, s) ? ACCENTS[s] : s; return t[0].toUpperCase() + t.slice(1); };
// 2000 -> « 2 000 »
const nf = n => Number(n || 0).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');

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

// Les longues listes : 15 lignes par page, « Page 1 sur 3 » en gris, boutons « Précédent » et « Suivant ».
function tranche(list, page, per = 15) {
  const n = Math.max(1, Math.ceil(list.length / per)), p = Math.min(Math.max(0, page), n - 1);
  return { p, n, list: list.slice(p * per, (p + 1) * per) };
}
const numero = ({ p, n }) => (n > 1 ? `\n-# Page ${p + 1} sur ${n}` : '');
const nav = ({ p, n }) => (n > 1 ? [row(button('prec', 'Précédent', ButtonStyle.Secondary, p <= 0), button('suiv', 'Suivant', ButtonStyle.Secondary, p >= n - 1))] : []);
async function liste(message, title, lines, empty, head = '') {
  let page = 0;
  const render = () => {
    const t = tranche(lines, page);
    page = t.p;
    return view(title, `${head ? `${head}\n\n` : ''}${t.list.join('\n') || empty}${numero(t)}`, nav(t));
  };
  const msg = await message.reply(render());
  if (lines.length <= 15) return;
  listen(msg, 120000, async i => {
    if (i.user.id !== message.author.id) return whisper(i, 'Refusé', "Ce menu n'est pas à toi.");
    page += i.customId === 'suiv' ? 1 : -1;
    await i.update(render());
  }, async () => { await msg.edit({ ...render(), components: [box(title, tranche(lines, page).list.join('\n'))] }); });
}

module.exports = { nf, tranche, numero, nav, liste, shop, V2, box, view, send, whisper, button, row, rand, stamp, amountOf, cap, listen, ButtonStyle };
