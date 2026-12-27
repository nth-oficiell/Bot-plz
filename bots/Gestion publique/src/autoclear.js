// +autoclear : un salon qui se vide tout seul. Chaque message écrit après l'activation part au bout du délai choisi.
// Les messages d'avant et les messages épinglés restent.
const { MessageFlags, PermissionFlagsBits: P, SnowflakeUtil } = require('discord.js');
const store = require('./store');
const { card, V2 } = require('./ui');

const KEY = 'autoclear';
const MIN = 5 * 60_000, MAX = 13 * 86400_000; // au-delà de 14 jours, Discord refuse la suppression groupée
const MAX_CHANNELS = 15;
const due = new Map(); // salon -> prochaine vérification utile
let timer = null, busy = false;

const conf = gid => store.get(gid, KEY, {});
const reply = (i, parts, hidden = false) => i.reply({ components: [card(null, parts)], flags: V2 | (hidden ? MessageFlags.Ephemeral : 0), allowedMentions: { parse: [] } });

function parse(t) {
  const m = /^(\d{1,5})\s*(m|min|h|j|d)$/i.exec(String(t || '').trim());
  return m ? Number(m[1]) * { m: 6e4, min: 6e4, h: 36e5, j: 864e5, d: 864e5 }[m[2].toLowerCase()] : null;
}
const human = ms => (ms >= 864e5 && ms % 864e5 === 0 ? `${ms / 864e5} j` : ms >= 36e5 && ms % 36e5 === 0 ? `${ms / 36e5} h` : `${Math.round(ms / 6e4)} min`);

async function clean(channel, r) {
  const now = Date.now();
  const list = [...(await channel.messages.fetch({ after: r.from, limit: 100, cache: false })).values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const old = list.filter(m => now - m.createdTimestamp >= r.ms);
  const gone = old.filter(m => !m.pinned && now - m.createdTimestamp < 14 * 86400_000 - 60_000);
  if (gone.length) await channel.bulkDelete(gone.map(m => m.id), true);
  // On ne relit jamais les messages déjà traités, même ceux qui restent parce qu'ils sont épinglés.
  if (old.length) { r.from = old.at(-1).id; store.save(); }
  const next = list[old.length];
  due.set(channel.id, old.length === 100 ? 0 : next ? next.createdTimestamp + r.ms : now + r.ms);
}

async function tick(client) {
  if (busy || !client.isReady()) return;
  busy = true;
  try {
    for (const gid of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(gid);
      if (!guild) continue;
      for (const [cid, r] of Object.entries(store.peek(gid, KEY))) {
        const ch = guild.channels.cache.get(cid);
        if (!ch || (due.get(cid) || 0) > Date.now()) continue;
        await clean(ch, r).catch(() => due.set(cid, Date.now() + 10 * 60_000)); // permission retirée : on réessaie plus tard
      }
    }
  } finally { busy = false; }
}
function start(client) {
  clearInterval(timer);
  timer = setInterval(() => tick(client).catch(e => console.error('[autoclear]', e.message)), 60_000);
  timer.unref?.();
}

function command(i) {
  const c = conf(i.guildId);
  const ch = i.options.getChannel('salon'), raw = i.options.getString('delai');
  if (!ch) {
    const list = Object.entries(c).filter(([id]) => i.guild.channels.cache.has(id));
    return reply(i, ['## Salons qui se vident seuls', list.length ? list.map(([id, r]) => `- <#${id}> : messages supprimés après ${human(r.ms)}`).join('\n') : 'Aucun salon pour le moment.',
      '-', '-# Ajouter : `autoclear #salon 2h`. Arrêter : `autoclear #salon off`.']);
  }
  if (/^(off|stop|non|0)$/i.test(raw || '')) {
    if (!c[ch.id]) return reply(i, [`<#${ch.id}> ne se vide pas tout seul.`], true);
    delete c[ch.id]; due.delete(ch.id); store.save();
    return reply(i, ['## Salons qui se vident seuls', `<#${ch.id}> garde de nouveau ses messages.`]);
  }
  const ms = parse(raw);
  if (!ms || ms < MIN || ms > MAX) return reply(i, ['Donne un délai entre 5 minutes et 13 jours : `30m`, `2h` ou `1j`. Pour arrêter : `off`.'], true);
  if (!ch.isTextBased?.() || ch.isThread?.()) return reply(i, ['Choisis un salon où on écrit.'], true);
  if (!ch.permissionsFor(i.guild.members.me)?.has([P.ViewChannel, P.ReadMessageHistory, P.ManageMessages])) return reply(i, [`Il me manque « Gérer les messages » ou « Voir les anciens messages » dans <#${ch.id}>.`], true);
  if (!c[ch.id] && Object.keys(c).filter(id => i.guild.channels.cache.has(id)).length >= MAX_CHANNELS) return reply(i, [`${MAX_CHANNELS} salons au plus.`], true);
  // Changer le délai garde le point de départ : les messages déjà concernés le restent.
  c[ch.id] = { ms, from: c[ch.id]?.from || SnowflakeUtil.generate().toString() };
  due.delete(ch.id); store.save();
  return reply(i, ['## Salons qui se vident seuls', `Dans <#${ch.id}>, chaque nouveau message sera supprimé après **${human(ms)}**.`, '-# Les messages déjà là et les messages épinglés restent.']);
}

module.exports = { command, start, tick, clean, KEY };
