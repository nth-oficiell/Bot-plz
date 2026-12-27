// Annonces Twitch (live) et YouTube (nouvelle vidéo), vérifiées toutes les 5 minutes, sans clé d'API.
const store = require('./store');
const { PermissionFlagsBits, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { card, V2 } = require('./ui');

const KEY = 'annonces';
const items = gid => store.peek(gid, KEY) || [];
const reply = (color, parts, eph) => ({ components: [card(color, parts)], flags: V2 | (eph ? MessageFlags.Ephemeral : 0), allowedMentions: { parse: [] } });
const get = async url => { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'fr' }, signal: AbortSignal.timeout(10000) }); return r.ok ? r.text() : null; };
const unxml = s => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

async function youtubeId(input) {
  const s = String(input).trim();
  if (/^UC[\w-]{22}$/.test(s)) return s;
  const url = /^https?:\/\//.test(s) ? s : `https://www.youtube.com/@${s.replace(/^@/, '')}`;
  const html = await get(url).catch(() => null);
  return html?.match(/"channelId":"(UC[\w-]{22})"/)?.[1] || html?.match(/channel\/(UC[\w-]{22})/)?.[1] || null;
}
async function youtubeLast(id) {
  const xml = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`).catch(() => null);
  const e = xml?.match(/<entry>([\s\S]*?)<\/entry>/)?.[1];
  if (!e) return null;
  return { id: e.match(/<yt:videoId>([^<]+)/)?.[1], title: unxml(e.match(/<title>([^<]*)/)?.[1]), author: unxml(xml.match(/<author>\s*<name>([^<]*)/)?.[1]) };
}
async function twitchLive(name) {
  const html = await get(`https://www.twitch.tv/${encodeURIComponent(name)}`).catch(() => null);
  if (!html) return null;
  if (!html.includes('"isLiveBroadcast":true')) return { live: false };
  const title = unxml(html.match(/<meta property="og:description" content="([^"]*)"/)?.[1] || '');
  return { live: true, title };
}

async function check(client, gid, a) {
  const ch = await client.channels.fetch(a.channel).catch(() => null);
  if (!ch?.isTextBased?.()) return;
  const ping = a.role ? (a.role === 'everyone' ? '@everyone' : `<@&${a.role}>`) : '';
  const mentions = a.role === 'everyone' ? { parse: ['everyone'] } : { roles: a.role ? [a.role] : [] };
  if (a.type === 'youtube') {
    const v = await youtubeLast(a.target); if (!v?.id) return;
    if (!a.last) { a.last = v.id; store.save(); return; }
    if (v.id === a.last) return;
    a.last = v.id; store.save();
    const url = `https://www.youtube.com/watch?v=${v.id}`;
    const c = card(0xED4245, [`## Nouvelle vidéo de ${v.author || 'la chaîne'}`, ping, `**${v.title}**`, { gallery: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` }],
      [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel('Regarder'))]);
    await ch.send({ components: [c], flags: V2, allowedMentions: mentions }).catch(() => {});
  } else {
    const s = await twitchLive(a.target); if (!s) return;
    if (s.live && !a.live) {
      const url = `https://www.twitch.tv/${a.target}`;
      const c = card(0x9B59B6, [`## ${a.target} est en live`, ping, s.title ? `**${s.title}**` : null, { gallery: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${a.target.toLowerCase()}-640x360.jpg?t=${Date.now()}` }],
        [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel('Regarder le live'))]);
      await ch.send({ components: [c], flags: V2, allowedMentions: mentions }).catch(() => {});
    }
    if (a.live !== s.live) { a.live = s.live; store.save(); }
  }
}

let timer = null;
function start(client) {
  if (timer) return;
  const run = async () => { for (const gid of store.guildsWith(KEY)) if (!(client.panelConf?.(gid)?.cmdModsOff || []).includes('annonces')) for (const a of items(gid)) await check(client, gid, a).catch(() => {}); };
  const mine = timer = setInterval(() => (!client.token || client.ws?.destroyed ? clearInterval(mine) : run()), 5 * 60_000); timer.unref?.(); // s'arrête avec le bot
  setTimeout(run, 20_000).unref?.();
}

async function command(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply(reply(0xED4245, ['Il faut la permission « Gérer le serveur ».'], true));
  const action = i.options.getString('action'), list = items(i.guildId);
  if (action === 'voir') return i.reply(reply(0x5865F2, ['## Annonces', list.length ? list.map((a, k) => `**${k + 1}.** ${a.type === 'youtube' ? 'YouTube' : 'Twitch'} : ${a.name || a.target} dans <#${a.channel}>${a.role ? ` (mention ${a.role === 'everyone' ? '@everyone' : `<@&${a.role}>`})` : ''}`).join('\n') : 'Aucune annonce.', '-', '-# Retirer : `+annonces retirer <numéro>`'], true));
  if (action === 'retirer') {
    const n = parseInt(i.options.getString('cible'), 10);
    if (!list[n - 1]) return i.reply(reply(0xED4245, ['Donne le numéro vu dans `+annonces voir`.'], true));
    store.set(i.guildId, KEY, list.filter((_, k) => k !== n - 1));
    return i.reply(reply(0x57F287, ['C’est retiré.'], true));
  }
  const target = (i.options.getString('cible') || '').trim(), ch = i.options.getChannel('salon') || i.channel, role = i.options.getRole('role');
  if (!target) return i.reply(reply(0xED4245, ['Donne la chaîne : `+annonces twitch nompseudo #salon` ou `+annonces youtube @chaine #salon`.'], true));
  if (list.length >= 10) return i.reply(reply(0xED4245, ['10 annonces maximum.'], true));
  if (!i.viaPrefix) await i.deferReply({ flags: MessageFlags.Ephemeral });
  const send = p => (i.viaPrefix ? i.reply(p) : i.editReply(p));
  const a = { type: action, channel: ch.id, role: role ? (role.id === i.guildId ? 'everyone' : role.id) : null };
  if (action === 'youtube') {
    const id = await youtubeId(target);
    if (!id) return send(reply(0xED4245, ['Je ne trouve pas cette chaîne YouTube. Donne son lien complet.']));
    const v = await youtubeLast(id);
    Object.assign(a, { target: id, name: v?.author || target, last: v?.id || null });
  } else {
    const name = target.replace(/^https?:\/\/(www\.)?twitch\.tv\//, '').replace(/[^\w]/g, '');
    if (!name) return send(reply(0xED4245, ['Pseudo Twitch invalide.']));
    const s = await twitchLive(name);
    Object.assign(a, { target: name, name, live: !!s?.live });
  }
  store.set(i.guildId, KEY, list.concat(a));
  return send(reply(0x57F287, ['## Annonce ajoutée', `${action === 'youtube' ? 'Nouvelles vidéos' : 'Lives'} de **${a.name}** annoncés dans <#${ch.id}>.`, '-', '-# Vérifié toutes les 5 minutes.']));
}

module.exports = { command, start, youtubeId, youtubeLast, twitchLive };
