// Mariages (+marier, +divorcer, +couple) et rappels (+rappel 10m texte, +rappels).
const store = require('./store');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { td, sep, V2, ContainerBuilder } = require('./ui');

function box(color, parts, rows = []) {
  const c = new ContainerBuilder().setAccentColor(color);
  for (const p of parts) p === '-' ? c.addSeparatorComponents(sep()) : c.addTextDisplayComponents(td(p));
  for (const r of rows) c.addActionRowComponents(r);
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}
const bad = t => ({ ...box(0xef4444, [t]), flags: V2 | MessageFlags.Ephemeral });
async function post(i, p) { if (i.viaPrefix) return i.reply(p); const r = await i.reply({ ...p, withResponse: true }); return r?.resource?.message || i.fetchReply(); }

// ------------------------------------------------------------------ mariages
const wed = gid => store.get(gid, 'mariages', { pairs: {} });
const day = t => `<t:${Math.floor(t / 1000)}:D>`;

async function marier(i) {
  const u = i.options.getUser('membre'), d = wed(i.guildId);
  if (!u || u.bot || u.id === i.user.id) return i.reply(bad('Choisis un autre membre (pas un bot).'));
  if (d.pairs[i.user.id]) return i.reply(bad(`Tu es déjà marié·e avec <@${d.pairs[i.user.id].with}>.`));
  if (d.pairs[u.id]) return i.reply(bad(`<@${u.id}> est déjà marié·e.`));
  const row = () => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('wed_yes').setLabel('Oui 💍').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId('wed_no').setLabel('Non').setStyle(ButtonStyle.Secondary));
  const msg = await post(i, { ...box(0xec4899, ['## 💍 Demande en mariage', `<@${i.user.id}> demande <@${u.id}> en mariage !`, '-# Réponse dans les 2 minutes.'], [row()]), allowedMentions: { users: [u.id] } });
  const col = msg.createMessageComponentCollector({ time: 120_000 });
  col.on('collect', async b => {
    if (b.user.id !== u.id) return b.reply(bad('Seul·e la personne demandée peut répondre.'));
    col.stop('done');
    if (b.customId === 'wed_no') return b.update(box(0x6b7280, ['## 💔 Demande refusée', `<@${u.id}> a dit non à <@${i.user.id}>.`]));
    const now = Date.now(), dd = wed(i.guildId);
    if (dd.pairs[i.user.id] || dd.pairs[u.id]) return b.update(box(0x6b7280, ['L’un de vous s’est marié entre-temps.']));
    dd.pairs[i.user.id] = { with: u.id, since: now }; dd.pairs[u.id] = { with: i.user.id, since: now }; store.save();
    return b.update(box(0xec4899, ['## 💒 Vive les mariés !', `<@${i.user.id}> et <@${u.id}> sont maintenant marié·es 🎉`]));
  });
  col.on('end', (_, why) => { if (why !== 'done') msg.edit(box(0x6b7280, ['## 💍 Demande expirée', `<@${u.id}> n’a pas répondu.`])).catch(() => {}); });
}

async function divorcer(i) {
  const d = wed(i.guildId), p = d.pairs[i.user.id];
  if (!p) return i.reply(bad('Tu n’es pas marié·e.'));
  delete d.pairs[i.user.id]; delete d.pairs[p.with]; store.save();
  return i.reply(box(0x6b7280, ['## 💔 Divorce', `<@${i.user.id}> et <@${p.with}> ne sont plus marié·es.`]));
}

async function couple(i) {
  const u = i.options.getUser('membre') || i.user, p = wed(i.guildId).pairs[u.id];
  if (!p) return i.reply(box(0x6b7280, [`<@${u.id}> n’est pas marié·e.`]));
  const days = Math.floor((Date.now() - p.since) / 86400_000);
  return i.reply(box(0xec4899, ['## 💞 Couple', `<@${u.id}> ❤️ <@${p.with}>`, `Marié·es depuis le ${day(p.since)} (${days} jour${days > 1 ? 's' : ''})`]));
}

// ------------------------------------------------------------------ rappels
const KEY = 'rappels';
const MAX = 30 * 86400_000;
const timers = new Map();
function parse(t) {
  const m = String(t || '').trim().toLowerCase().match(/^(\d+)\s*(s|sec|m|min|h|j|d)$/);
  if (!m) return null;
  return Number(m[1]) * { s: 1e3, sec: 1e3, m: 6e4, min: 6e4, h: 36e5, j: 864e5, d: 864e5 }[m[2]];
}
const list = gid => store.peek(gid, KEY) || [];
async function fire(client, gid, r) {
  timers.delete(r.id);
  store.set(gid, KEY, list(gid).filter(x => x.id !== r.id));
  const ch = await client.channels.fetch(r.channel).catch(() => null);
  const p = { ...box(0xf59e0b, ['## ⏰ Rappel', r.text, `-# Demandé ${`<t:${Math.floor(r.at / 1000)}:R>`}`]), allowedMentions: { users: [r.user] } };
  p.components.unshift(new ContainerBuilder().addTextDisplayComponents(td(`<@${r.user}>`)));
  if (ch?.isTextBased?.()) await ch.send(p).catch(() => {});
}
function arm(client, gid, r) {
  const t = setTimeout(() => (r.when - Date.now() > 2 ** 31 - 1 ? arm(client, gid, r) : fire(client, gid, r)), Math.min(Math.max(0, r.when - Date.now()), 2 ** 31 - 1));
  t.unref?.(); timers.set(r.id, t);
}
function restore(client) { for (const gid of store.guildsWith(KEY)) for (const r of list(gid)) arm(client, gid, r); }

async function rappel(i) {
  const ms = parse(i.options.getString('duree')), text = (i.options.getString('texte') || '').slice(0, 1500);
  if (!ms || ms < 10_000 || ms > MAX) return i.reply(bad('Durée entre 10 s et 30 jours, par exemple `10m`, `2h`, `3j`.'));
  if (!text) return i.reply(bad('Écris de quoi te rappeler : `+rappel 2h sortir le chien`.'));
  const mine = list(i.guildId).filter(x => x.user === i.user.id);
  if (mine.length >= 10) return i.reply(bad('10 rappels maximum en même temps.'));
  const r = { id: `${Date.now()}${Math.random().toString(36).slice(2, 6)}`, user: i.user.id, channel: i.channelId, text, at: Date.now(), when: Date.now() + ms };
  store.set(i.guildId, KEY, list(i.guildId).concat(r));
  arm(i.client, i.guildId, r);
  return i.reply(box(0xf59e0b, ['## ⏰ Rappel noté', `Je te le rappelle <t:${Math.floor(r.when / 1000)}:R> ici.`, `> ${text.replace(/\n/g, '\n> ')}`]));
}

async function rappels(i) {
  const mine = list(i.guildId).filter(x => x.user === i.user.id).sort((a, b) => a.when - b.when);
  if (i.options.getString('action') === 'effacer') {
    for (const r of mine) { clearTimeout(timers.get(r.id)); timers.delete(r.id); }
    store.set(i.guildId, KEY, list(i.guildId).filter(x => x.user !== i.user.id));
    return i.reply(box(0x6b7280, ['Tes rappels sont effacés.']));
  }
  return i.reply({ ...box(0xf59e0b, ['## ⏰ Tes rappels', mine.length ? mine.map(r => `<t:${Math.floor(r.when / 1000)}:R> — ${r.text.slice(0, 80)}`).join('\n') : 'Aucun rappel.', '-# `+rappels effacer` pour tout effacer.']), flags: V2 | MessageFlags.Ephemeral });
}

module.exports = { marier, divorcer, couple, rappel, rappels, restore, parse };
