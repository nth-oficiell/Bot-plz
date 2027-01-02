const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits } = require('discord.js');
const lavalink = require('./lavalink');
const botconfig = require('./botconfig');
const { card, RED } = require('./v2');
const player_ = require('./player');

const MAX_QUEUE = 100;

// Réglages du serveur faits depuis le site (volume, file, annonces, DJ).
const confOf = (guildId) => boundClient?.panelConf?.(guildId)?.mu || {};
const volumeCap = (guildId) => confOf(guildId).volumeMax || 100;
const maxQueue = (guildId) => confOf(guildId).maxQueue || MAX_QUEUE;

// Raison du refus d'une piste ou d'un salon vocal, null si c'est autorisé.
function refuse(guild, voiceChannel, track) {
  const c = confOf(guild.id);
  const rooms = (c.voice || []).filter((id) => guild.channels.cache.has(id));
  if (rooms.length && !rooms.includes(voiceChannel.id)) return `La musique est réservée à ${rooms.slice(0, 5).map((id) => `<#${id}>`).join(', ')}.`;
  const t = lavalink.toDisplay(track);
  const title = `${t?.title || ''} ${t?.author || ''}`.toLowerCase();
  if ((c.words || []).some((w) => title.includes(w.toLowerCase()))) return 'Cette musique est interdite sur ce serveur.';
  const who = track?.__raw?.requester?.id;
  if (c.perUser && who) {
    const mine = (states.get(guild.id)?.player?.queue?.tracks || []).filter((x) => x.requester?.id === who).length;
    if (mine >= c.perUser) return `Tu as déjà ${mine} musique${mine > 1 ? 's' : ''} dans la file, attends qu'elles passent.`;
  }
  if (c.maxMinutes && t && !t.isLive && t.duration > c.maxMinutes * 60) return `Cette musique est trop longue (**${c.maxMinutes} min** maximum sur ce serveur).`;
  return null;
}

// Commandes réservées aux DJ quand des rôles DJ sont choisis. Seul avec le bot, chacun reste libre.
const DJ_ONLY = new Set(['pause', 'resume', 'toggle', 'skip', 'back', 'jump', 'seek', 'stop', 'loop', 'shuffle', 'filter', 'volume', 'volup', 'voldown', 'remove', 'clear', 'radio']);
function djRefusal(i, action) {
  if (!DJ_ONLY.has(action) || !i.guild) return null;
  const roles = (confOf(i.guildId).dj || []).filter((id) => i.guild.roles.cache.has(id));
  if (!roles.length || roles.some((id) => i.member?.roles?.cache?.has(id))) return null;
  if (i.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild)) return null;
  if (globalThis.__glowGranted?.() || i.client?.commandGranted?.(i, action)) return null; // accès donné depuis Gestion
  const humans = i.member?.voice?.channel?.members?.filter?.((m) => !m.user.bot).size;
  if (humans === 1) return null;
  return `Réservé aux DJ : ${roles.slice(0, 5).map((id) => `<@&${id}>`).join(', ')}.`;
}

// Suite automatique (/radio) : gardée par serveur, elle survit à un redémarrage.
const RADIO_FILE = path.join(__dirname, '..', 'data', 'radio.json');
let radios = null;
function radioSet() {
  if (!radios) {
    try { radios = new Set(JSON.parse(fs.readFileSync(RADIO_FILE, 'utf8')).map(String)); } catch { radios = new Set(); }
  }
  return radios;
}
const isRadio = (guildId) => radioSet().has(String(guildId));
function setRadio(guildId, on) {
  if (on) radioSet().add(String(guildId)); else radioSet().delete(String(guildId));
  try {
    fs.mkdirSync(path.dirname(RADIO_FILE), { recursive: true });
    fs.writeFileSync(RADIO_FILE, JSON.stringify([...radioSet()]));
  } catch (e) { console.error('[musique] radio non sauvegardée :', e.message); }
  return !!on;
}

// La file est vide : ajoute une musique proche de la dernière, s'il reste quelqu'un pour l'écouter.
const HEARD_MAX = 40;
async function autoPlay(player, last) {
  const s = states.get(player.guildId);
  if (!s || s.destroyed || !isRadio(player.guildId) || !last?.info) return;
  if (player.queue?.tracks?.length) return;
  const guild = boundClient?.guilds?.cache?.get(player.guildId);
  const voice = guild?.channels?.cache?.get(player.voiceChannelId);
  if (!voice?.members?.some((m) => !m.user.bot)) return;
  const same = (t) => `${t.info.title}`.toLowerCase().replace(/[([].*?[)\]]/g, '').replace(/\s+/g, ' ').trim();
  s.heard ||= [];
  for (const t of [last, ...(player.queue?.previous || [])]) if (t?.info) for (const k of [t.info.identifier, same(t)]) if (k && !s.heard.includes(k)) s.heard.push(k);
  s.heard = s.heard.slice(-HEARD_MAX * 2);
  const me = { id: boundClient.user.id, username: boundClient.user.username };
  const next = (await lavalink.related(last, me))
    .find((t) => !s.heard.includes(t.info.identifier) && !s.heard.includes(same(t)) && !refuse(guild, voice, lavalink.toDisplay(t)));
  if (next && !s.destroyed && !player.queue?.tracks?.length) await player.queue.add(next);
}
lavalink.setOnEmpty(autoPlay);

// guildId -> etat local (le player Lavalink garde la file, la piste en cours et la boucle).
const states = new Map();
// Verrou par serveur : deux /play simultanes ne doivent pas creer deux players.
const locks = new Map();
let boundManager = null;
let boundClient = null;

function fmtDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtLong(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (s || !parts.length) parts.push(`${s} s`);
  return parts.join(' ');
}

function trackLine(track) {
  const d = lavalink.toDisplay(track);
  if (!d) return '';
  const bits = [];
  if (d.author) bits.push(d.author);
  if (d.isLive) bits.push('live');
  else if (d.duration) bits.push(fmtDuration(d.duration));
  const name = d.url ? `[${d.title}](${d.url})` : `**${d.title}**`;
  return `${name}${bits.length ? `\n${bits.join(' · ')}` : ''}`;
}

// Pochette de la piste, si la source en fournit une (URL http(s) uniquement).
function trackArt(track) {
  const url = lavalink.toDisplay(track)?.thumbnail || '';
  return /^https?:\/\//.test(url) ? url : null;
}

function send(s, title, body, extra = {}) {
  if (!s?.textChannel?.send) return;
  s.textChannel.send(card({ title, body, ...extra })).catch(() => {});
}

function makeState(guildId, voiceChannelId, textChannel) {
  const s = {
    guildId,
    voiceChannelId,
    textChannel,
    player: null,
    volume: Math.min(confOf(guildId).volume || botconfig.get().defaultVolume, volumeCap(guildId)),
    loop: ['track', 'queue'].includes(confOf(guildId).loop) ? confOf(guildId).loop : 'off',
    filterName: 'off',
    skipStartAnnounce: false,
    lastAnnouncedId: null,
    destroyed: false,
  };
  // Compatibilite avec les commandes : s.current et s.queue sont des vues sur le player Lavalink.
  Object.defineProperty(s, 'current', {
    enumerable: true,
    get() {
      return lavalink.toDisplay(s.player?.queue?.current);
    },
  });
  Object.defineProperty(s, 'queue', {
    enumerable: true,
    get() {
      const tracks = s.player?.queue?.tracks || [];
      return tracks.map((t) => lavalink.toDisplay(t));
    },
  });
  return s;
}

function getState(guildId) {
  return states.get(guildId) || null;
}

// Musiques precedentes (historique Lavalink), les plus recentes en premier.
function getPrevious(guildId) {
  const s = states.get(guildId);
  const tracks = s?.player?.queue?.previous || [];
  return tracks.map((t) => lavalink.toDisplay(t)).filter(Boolean);
}

function onTrackStart(player, track) {
  const s = states.get(player.guildId);
  if (!s || s.destroyed) return;
  s.player = player;
  const t = lavalink.toDisplay(track);
  if (s.skipStartAnnounce) {
    s.skipStartAnnounce = false;
    s.lastAnnouncedId = t?.id || null;
    return;
  }
  // Meme piste relancee par la boucle "musique en cours" : pas de doublon.
  // Une deuxieme copie de la meme musique dans la file doit etre annoncee.
  if (t && t.id && t.id === s.lastAnnouncedId && (s.loop === 'track' || player.repeatMode === 'track')) return;
  s.lastAnnouncedId = t?.id || null;
  if (t && confOf(player.guildId).announce !== false) s.textChannel?.send?.(player_.playerCard(s))?.catch?.(() => {});
}

function onQueueEnd(player) {
  const s = states.get(player.guildId);
  if (!s || s.destroyed) return;
  // Une piste a peut-etre ete ajoutee juste avant : on verifie l'etat reel du player.
  if (player.queue?.current || (player.queue?.tracks?.length || 0) > 0) return;
  s.lastAnnouncedId = null;
  s.skipStartAnnounce = false;
  send(s, 'File terminée', `Je quitte le salon vocal dans ${lavalink.idleMinutes()} minute${lavalink.idleMinutes() > 1 ? 's' : ''}.`);
}

function onTrackError(player, track, payload) {
  const s = states.get(player.guildId);
  if (!s || s.destroyed) return;
  const t = lavalink.toDisplay(track || player.queue?.current);
  const reason = payload?.exception?.message || payload?.message || payload?.error || 'Lecture impossible.';
  s.skipStartAnnounce = false;
  send(s, 'Lecture impossible', `${t ? `**${t.title}**\n` : ''}${lavalink.explainError(reason)}`, { color: RED });
  // Lavalink envoie normalement TrackEndEvent (loadFailed) ensuite : la file avance seule.
  // Filet de securite si ce n'est pas le cas.
  setTimeout(() => {
    if (s.destroyed) return;
    const p = s.player;
    if (p && p.playing && p.queue?.current === track) {
      Promise.resolve(p.skip(0, false)).catch(() => {});
    }
  }, 2000).unref?.();
}

function onTrackStuck(player, track) {
  const s = states.get(player.guildId);
  if (!s || s.destroyed) return;
  const t = lavalink.toDisplay(track || player.queue?.current);
  s.skipStartAnnounce = false;
  send(s, 'Lecture impossible', `${t ? `**${t.title}**\n` : ''}La lecture est bloquée, je passe à la suite.`, { color: RED });
}

function onPlayerDestroy(player) {
  const s = states.get(player.guildId);
  if (!s) return;
  s.destroyed = true;
  if (s.player === player) s.player = null;
  states.delete(player.guildId);
}

function bind(manager) {
  if (!manager || manager === boundManager) return;
  boundManager = manager;
  manager.on('trackStart', onTrackStart);
  manager.on('queueEnd', onQueueEnd);
  manager.on('trackError', onTrackError);
  manager.on('trackStuck', onTrackStuck);
  manager.on('playerDestroy', onPlayerDestroy);
  // Bot déplacé dans un autre salon : sinon plus personne ne pouvait commander la musique.
  manager.on('playerMove', (player, from, to) => {
    const s = states.get(player.guildId);
    if (s && to) s.voiceChannelId = to;
  });
}

// A appeler quand le bot Discord est pret (events/ready.js).
function attach(client) {
  if (!client || boundClient === client) {
    bind(lavalink.getManager());
    return;
  }
  boundClient = client;
  const manager = lavalink.attach(client);
  bind(manager);
}

function ensureManager() {
  const manager = lavalink.getManager();
  if (!manager) throw new Error("Le bot musique n'est pas encore prêt. Réessaie dans un instant.");
  return manager;
}

function firstLineError(e) {
  return e?.message || 'Lavalink indisponible.';
}

function serialize(guildId, task) {
  const prev = locks.get(guildId) || Promise.resolve();
  const run = prev.then(task, task);
  const done = run.then(() => {}, () => {});
  locks.set(guildId, done);
  done.then(() => { if (locks.get(guildId) === done) locks.delete(guildId); });
  return run;
}

// Detruit le player et l'etat local apres une erreur (sinon le serveur reste bloque).
async function abandon(s, guildId) {
  if (!s) return;
  s.destroyed = true;
  if (states.get(guildId) === s) states.delete(guildId);
  try { await s.player?.destroy('Connexion impossible', true); } catch {}
}

// Ajoute une piste (objet renvoye par lavalink.search) et lance la lecture si besoin.
function enqueue(args) {
  return serialize(args.guild.id, () => addTrack(args));
}

async function addTrack({ guild, voiceChannel, textChannel, track }) {
  const manager = ensureManager();
  const raw = track?.__raw;
  if (!raw) throw new Error('Musique invalide.');
  const refused = refuse(guild, voiceChannel, track);
  if (refused) throw new Error(refused);
  let s = states.get(guild.id);
  let created = false;
  if (!s) {
    s = makeState(guild.id, voiceChannel.id, textChannel);
    states.set(guild.id, s);
    created = true;
  }
  if ((s.player?.queue?.tracks?.length || 0) >= maxQueue(guild.id)) {
    if (created) {
      s.destroyed = true;
      states.delete(guild.id);
    }
    return { ok: false, reason: 'full' };
  }
  let freshPlayer = false;
  if (!s.player) {
    const node = lavalink.getNode();
    if (!node) {
      if (created) {
        s.destroyed = true;
        states.delete(guild.id);
      }
      throw new Error(lavalink.NO_NODE);
    }
    freshPlayer = true;
    try {
      const player = manager.createPlayer({
        guildId: guild.id,
        voiceChannelId: voiceChannel.id,
        textChannelId: textChannel.id,
        node: node.id,
        selfDeaf: true,
        selfMute: false,
        volume: s.volume,
      });
      s.player = player;
      await player.connect();
      if (s.loop !== 'off') await player.setRepeatMode(s.loop);
    } catch (e) {
      await abandon(s, guild.id);
      throw new Error(lavalink.explainError(e));
    }
  }
  s.textChannel = guild.channels?.cache?.get(confOf(guild.id).channel) || textChannel;
  s.voiceChannelId = voiceChannel.id;
  const player = s.player;
  const first = !player.queue?.current && !player.playing && !player.paused;
  let size;
  try {
    size = await player.queue.add(raw);
  } catch (e) {
    if (freshPlayer) await abandon(s, guild.id);
    throw new Error(firstLineError(e));
  }
  if (first) {
    s.skipStartAnnounce = true;
    try {
      await player.play();
    } catch (e) {
      s.skipStartAnnounce = false;
      await abandon(s, guild.id);
      throw new Error(lavalink.explainError(e));
    }
    return { ok: true, started: true };
  }
  const position = Number.isFinite(size) ? Math.max(1, size) : Math.max(1, s.queue.length);
  return { ok: true, started: false, position };
}

async function pause(guildId) {
  const s = states.get(guildId);
  if (!s || !s.current) return { ok: false, reason: 'empty' };
  const p = s.player;
  if (!p) return { ok: false, reason: 'empty' };
  if (p.paused) return { ok: false, reason: 'already' };
  if (!p.playing) return { ok: false, reason: 'notready' };
  try {
    await p.pause();
  } catch {
    return { ok: false, reason: 'notready' };
  }
  return { ok: true };
}

async function resume(guildId) {
  const s = states.get(guildId);
  if (!s || !s.current) return { ok: false, reason: 'empty' };
  const p = s.player;
  if (!p) return { ok: false, reason: 'empty' };
  if (!p.paused) return { ok: false, reason: 'already' };
  try {
    await p.resume();
  } catch {
    return { ok: false, reason: 'notready' };
  }
  return { ok: true };
}

async function skip(guildId) {
  const s = states.get(guildId);
  if (!s || !s.current || !s.player) return { ok: false, reason: 'empty' };
  s.skipStartAnnounce = false;
  try {
    await s.player.skip(0, false);
  } catch {
    return { ok: false, reason: 'empty' };
  }
  return { ok: true };
}

async function stop(guildId) {
  const s = states.get(guildId);
  if (!s) return false;
  await destroyState(guildId);
  return true;
}

async function setVolume(guildId, volume) {
  const s = states.get(guildId);
  if (!s || !s.player) return { ok: false, reason: 'empty' };
  const v = Math.max(0, Math.min(volumeCap(guildId), Math.round(Number(volume))));
  try {
    await s.player.setVolume(v);
  } catch {
    return { ok: false, reason: 'error' };
  }
  s.volume = v;
  return { ok: true, volume: v };
}

async function setLoop(guildId, mode) {
  const s = states.get(guildId);
  if (!s) return { ok: false, reason: 'empty' };
  const m = mode === 'track' || mode === 'queue' ? mode : 'off';
  s.loop = m;
  try {
    await s.player?.setRepeatMode(m);
  } catch {}
  return { ok: true, loop: m };
}

async function shuffle(guildId) {
  const s = states.get(guildId);
  if (!s || !s.player) return { ok: false, reason: 'empty' };
  let count;
  try {
    count = await s.player.queue.shuffle();
  } catch {
    return { ok: false, reason: 'empty' };
  }
  return { ok: true, count: Number.isFinite(count) ? count : s.queue.length };
}

async function removeAt(guildId, index) {
  const s = states.get(guildId);
  if (!s || !s.player) return { ok: false, reason: 'empty' };
  const i = Number(index) - 1;
  const tracks = s.player.queue?.tracks || [];
  if (!Number.isInteger(i) || i < 0 || i >= tracks.length) {
    return { ok: false, reason: 'range', size: tracks.length };
  }
  const track = lavalink.toDisplay(tracks[i]);
  try {
    await s.player.queue.splice(i, 1);
  } catch {
    return { ok: false, reason: 'error' };
  }
  return { ok: true, track, size: (s.player.queue?.tracks || []).length };
}

async function clearQueue(guildId) {
  const s = states.get(guildId);
  if (!s || !s.player) return { ok: false, reason: 'empty' };
  const tracks = s.player.queue?.tracks || [];
  const count = tracks.length;
  if (count) {
    try {
      await s.player.queue.splice(0, count);
    } catch {
      return { ok: false, reason: 'error' };
    }
  }
  return { ok: true, count };
}

// Reprend la musique precedente (historique Lavalink). Verrouille comme enqueue :
// un /back et un /play simultanes ne doivent pas se marcher dessus.
function back(guildId) {
  return serialize(guildId, () => doBack(guildId));
}

async function doBack(guildId) {
  const s = states.get(guildId);
  if (!s || !s.player) return { ok: false, reason: 'empty' };
  let previous;
  try {
    previous = await s.player.queue.shiftPrevious();
  } catch {
    return { ok: false, reason: 'error' };
  }
  if (!previous) return { ok: false, reason: 'none' };
  s.skipStartAnnounce = false;
  try {
    await s.player.play({ clientTrack: previous });
  } catch {
    return { ok: false, reason: 'error' };
  }
  return { ok: true };
}

// Applique un filtre audio unique (remet tout a zero avant de l'activer).
// Rappeler avec le meme nom l'eteint (voir commands.js).
async function setFilter(guildId, name) {
  const s = states.get(guildId);
  if (!s || !s.player) return { ok: false, reason: 'empty' };
  const fm = s.player.filterManager;
  try {
    await fm.resetFilters();
    await fm.clearEQ();
    switch (name) {
      case 'off':
        break;
      case 'bassboost':
        await fm.setEQPreset('BassboostMedium');
        break;
      case 'nightcore':
        await fm.toggleNightcore();
        break;
      case 'vaporwave':
        await fm.toggleVaporwave();
        break;
      case 'karaoke':
        await fm.toggleKaraoke();
        break;
      case '8d':
        await fm.toggleRotation();
        break;
      case 'vibrato':
        await fm.toggleVibrato();
        break;
      case 'tremolo':
        await fm.toggleTremolo();
        break;
      default:
        return { ok: false, reason: 'unknown' };
    }
  } catch {
    return { ok: false, reason: 'error' };
  }
  s.filterName = name;
  return { ok: true, filter: name };
}

async function destroyState(guildId) {
  const s = states.get(guildId);
  if (!s) return;
  s.destroyed = true;
  states.delete(guildId);
  try {
    await s.player?.destroy('Arret manuel', true);
  } catch {}
}

function cleanupAll() {
  for (const guildId of [...states.keys()]) {
    const s = states.get(guildId);
    if (!s) continue;
    s.destroyed = true;
    states.delete(guildId);
    try { Promise.resolve(s.player?.destroy('Arret du bot', true)).catch(() => {}); } catch {}
  }
  lavalink.cleanup();
}

module.exports = {
  isRadio,
  setRadio,
  autoPlay,
  MAX_QUEUE,
  maxQueue,
  djRefusal,
  states,
  fmtDuration,
  fmtLong,
  trackLine,
  trackArt,
  getState,
  getPrevious,
  attach,
  enqueue,
  pause,
  resume,
  skip,
  stop,
  back,
  setVolume,
  setLoop,
  setFilter,
  shuffle,
  removeAt,
  clearQueue,
  destroyState,
  cleanupAll,
};
