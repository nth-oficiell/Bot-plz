// Messages programmés (+programmer) et compte à rebours (+rebours) qui se met à jour tout seul.
const store = require('./store');
const { PermissionFlagsBits, MessageFlags, ChannelType } = require('discord.js');
const { card, brut, V2 } = require('./ui');
const { parse } = require('./social');

const box = (color, parts) => ({ components: [card(color, parts)], flags: V2, allowedMentions: { parse: [] } });
const bad = t => ({ ...box(0xef4444, [t]), flags: V2 | MessageFlags.Ephemeral });
const can = i => i.memberPermissions?.has(PermissionFlagsBits.ManageMessages);
const ts = (t, f = 'F') => `<t:${Math.floor(t / 1000)}:${f}>`;

// Une date : « 2h », « 3j », « 25/12 18:00 » ou « 2027-01-01 00:00 » (heure de Paris).
function when(text) {
  const ms = parse(text); if (ms) return Date.now() + ms;
  const m = String(text || '').trim().match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?:\s+(\d{1,2})[:h](\d{2})?)?$/) || null;
  const iso = String(text || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  let y, mo, d, h = 0, mi = 0;
  if (m) { d = +m[1]; mo = +m[2]; y = m[3] ? +m[3] : new Date().getFullYear(); h = +(m[4] || 0); mi = +(m[5] || 0); }
  else if (iso) { y = +iso[1]; mo = +iso[2]; d = +iso[3]; h = +(iso[4] || 0); mi = +(iso[5] || 0); }
  else return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = new Date(guess).toLocaleString('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' }).match(/GMT([+-]\d+)/);
  let t = guess - (off ? +off[1] : 1) * 3600_000;
  if (m && !m[3] && t < Date.now()) t = Date.UTC(y + 1, mo - 1, d, h, mi) - (off ? +off[1] : 1) * 3600_000;
  return Number.isFinite(t) ? t : null;
}

const timers = new Map();
const items = gid => store.peek(gid, 'programmes') || [];
const put = (gid, l) => store.set(gid, 'programmes', l);

function left(ms) {
  if (ms <= 0) return null;
  const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
  return [d && `**${d}** j`, (d || h) && `**${h}** h`, `**${m}** min`].filter(Boolean).join(' ');
}
const reboursView = r => { const l = left(r.when - Date.now()); return box(l ? 0x8b5cf6 : 0x22c55e, [`## ${r.title}`, l ? `Plus que ${l}` : '## C’est maintenant !', `-# ${ts(r.when)}`]); };

async function tick(client, gid, r) {
  if (!client.token) return; // bot arrêté : ce sera fait au prochain démarrage
  timers.delete(r.id);
  const done = r.when <= Date.now();
  if (r.kind === 'msg' && !done) return arm(client, gid, r); // un minuteur ne dépasse pas 24,8 jours
  const ch = await client.channels.fetch(r.channel).catch(() => null);
  if (r.kind === 'msg') {
    if (ch?.isTextBased?.()) await brut(() => ch.send({ ...box(0x3b82f6, [r.text]), allowedMentions: { parse: ['users', 'roles'] } })).catch(() => {});
  } else if (ch) {
    const msg = await ch.messages.fetch(r.message).catch(() => null);
    if (!msg) { put(gid, items(gid).filter(x => x.id !== r.id)); return; }
    await msg.edit(reboursView(r)).catch(() => {});
    if (done && r.ping) await ch.send({ components: [card(null, ['## Compte à rebours terminé', '@everyone'])], flags: V2, allowedMentions: { parse: ['everyone'] } }).catch(() => {});
  }
  if (r.kind === 'msg' || done) { put(gid, items(gid).filter(x => x.id !== r.id)); return; }
  arm(client, gid, r);
}
function arm(client, gid, r) {
  const ms = r.when - Date.now();
  const next = r.kind === 'msg' ? ms : Math.min(ms, ms > 864e5 ? 3600_000 : 60_000);
  const t = setTimeout(() => tick(client, gid, r), Math.min(Math.max(0, next), 2 ** 31 - 1));
  t.unref?.(); timers.set(r.id, t);
}
function restore(client) { for (const gid of store.guildsWith('programmes')) for (const r of items(gid)) arm(client, gid, r); }
// En préfixe, « 31/12 23:59 » arrive coupé en deux : on recolle l'heure.
function split(i, other) {
  let q = i.options.getString('quand') || '', rest = i.options.getString(other) || '';
  const m = rest.match(/^(\d{1,2}[:h]\d{2})\s*([\s\S]*)$/);
  if (i.viaPrefix && m && /\d\/|\d-\d/.test(q)) { q += ' ' + m[1]; rest = m[2]; }
  return [q, rest];
}
const newId = () => `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

async function programmer(i) {
  if (!can(i)) return i.reply(bad('Il faut la permission « Gérer les messages ».'));
  const [q, tx] = split(i, 'texte'); const at = when(q), ch = i.options.getChannel('salon') || i.channel, text = tx.slice(0, 3500);
  if (!at || at < Date.now() + 10_000 || at > Date.now() + 365 * 864e5) return i.reply(bad('Quand ? Par exemple `2h`, `3j` ou `31/12 23:59` (heure de Paris), dans moins d’un an.'));
  if (!text) return i.reply(bad('Écris le message.'));
  if (items(i.guildId).filter(x => x.kind === 'msg').length >= 25) return i.reply(bad('25 messages programmés maximum.'));
  const r = { id: newId(), kind: 'msg', channel: ch.id, text, when: at, by: i.user.id };
  put(i.guildId, items(i.guildId).concat(r)); arm(i.client, i.guildId, r);
  return i.reply(box(0x3b82f6, ['## Message programmé', `Dans <#${ch.id}> le ${ts(at)} (${ts(at, 'R')}).`, '-', text.slice(0, 300)]));
}

async function programmes(i) {
  if (!can(i)) return i.reply(bad('Il faut la permission « Gérer les messages ».'));
  const l = items(i.guildId).sort((a, b) => a.when - b.when);
  const n = i.options.getInteger('annuler');
  if (n) {
    const r = l[n - 1]; if (!r) return i.reply(bad('Ce numéro n’existe pas.'));
    clearTimeout(timers.get(r.id)); timers.delete(r.id); put(i.guildId, l.filter(x => x.id !== r.id));
    return i.reply(box(0x6b7280, ['C’est annulé.']));
  }
  return i.reply({ ...box(0x3b82f6, ['## Programmés', l.length ? l.map((r, k) => `**${k + 1}.** ${r.kind === 'msg' ? 'Message' : 'Rebours'} ·<#${r.channel}> ${ts(r.when, 'R')} — ${(r.text || r.title).slice(0, 60)}`).join('\n') : 'Rien de programmé.', '-# `+programmes <numéro>` pour annuler.']), flags: V2 | MessageFlags.Ephemeral });
}

async function rebours(i) {
  if (!can(i)) return i.reply(bad('Il faut la permission « Gérer les messages ».'));
  const [q, tl] = split(i, 'titre'); const at = when(q), title = (tl || 'Compte à rebours').slice(0, 200);
  if (!at || at < Date.now() + 60_000 || at > Date.now() + 365 * 864e5) return i.reply(bad('Quand ? Par exemple `31/12 23:59` ou `5j` (dans moins d’un an).'));
  const r = { id: newId(), kind: 'rebours', channel: i.channelId, title, when: at, ping: !!i.options.getBoolean('everyone') };
  let msg;
  if (i.viaPrefix) msg = await i.reply(reboursView(r)); else { const x = await i.reply({ ...reboursView(r), withResponse: true }); msg = x?.resource?.message || await i.fetchReply(); }
  r.message = msg.id;
  put(i.guildId, items(i.guildId).concat(r)); arm(i.client, i.guildId, r);
}

module.exports = { programmer, programmes, rebours, restore, when };
