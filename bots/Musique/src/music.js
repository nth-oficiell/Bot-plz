const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  StreamType,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  NoSubscriberBehavior,
} = require('@discordjs/voice');
const path = require('path');
const ytdlp = require('./ytdlp');
const { panel, note } = require('./v2');

const IDLE_MS = 2 * 60 * 1000;
const START_TIMEOUT_MS = 25000;
const MAX_QUEUE = 100;

// guildId -> etat de lecture
const states = new Map();

// prism-media est une dependance de @discordjs/voice : on le resout depuis son dossier.
let prismCache;
function loadPrism() {
  if (prismCache !== undefined) return prismCache;
  try {
    prismCache = require('prism-media');
    return prismCache;
  } catch {}
  try {
    const voiceDir = path.dirname(require.resolve('@discordjs/voice'));
    const file = require.resolve('prism-media', { paths: [voiceDir] });
    prismCache = require(file);
    return prismCache;
  } catch {
    prismCache = null;
    return prismCache;
  }
}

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
  if (!track) return '';
  const bits = [];
  if (track.author) bits.push(track.author);
  if (track.isLive) bits.push('live');
  else if (track.duration) bits.push(fmtDuration(track.duration));
  return `[${track.title}](${track.url})${bits.length ? `\n${bits.join(' · ')}` : ''}`;
}

function getState(guildId) {
  return states.get(guildId) || null;
}

function clearIdle(s) {
  if (s.idleTimer) {
    clearTimeout(s.idleTimer);
    s.idleTimer = null;
  }
}

function clearStartTimer(s) {
  if (s.startTimer) {
    clearTimeout(s.startTimer);
    s.startTimer = null;
  }
}

function killProc(s) {
  clearStartTimer(s);
  if (!s.proc) return;
  const proc = s.proc;
  s.proc = null;
  try { proc.stdout?.destroy(); } catch {}
  try { proc.stderr?.destroy(); } catch {}
  try { proc.kill('SIGKILL'); } catch {}
}

function send(s, title, body) {
  if (!s?.textChannel) return;
  const payload = title ? panel(title, body) : note(body);
  s.textChannel.send(payload).catch(() => {});
}

function createState(guild, voiceChannel, textChannel) {
  const player = createAudioPlayer({
    behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
  });
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
  });
  const s = {
    guildId: guild.id,
    voiceChannelId: voiceChannel.id,
    textChannel,
    connection,
    player,
    queue: [],
    current: null,
    resource: null,
    proc: null,
    errText: null,
    volume: 100,
    loop: 'off',
    idleTimer: null,
    startTimer: null,
    skipRequested: false,
    pendingFallback: false,
    destroyed: false,
  };
  // Sans abonnement, le bot rejoint le vocal mais aucun son n'est envoye.
  connection.subscribe(player);
  states.set(guild.id, s);

  connection.on('error', (e) => console.error('[musique] connexion :', e.message));
  connection.on(VoiceConnectionStatus.Disconnected, () => {
    Promise.race([
      entersState(connection, VoiceConnectionStatus.Signalling, 5000),
      entersState(connection, VoiceConnectionStatus.Connecting, 5000),
    ]).catch(() => {
      if (states.get(guild.id) === s) destroyState(guild.id);
    });
  });

  player.on('stateChange', (oldState, newState) => {
    if (s.destroyed) return;
    if (newState.status === AudioPlayerStatus.Playing && newState.resource && newState.resource === s.resource) {
      newState.resource.__started = true;
      clearStartTimer(s);
    }
    if (newState.status === AudioPlayerStatus.Idle && oldState.status !== AudioPlayerStatus.Idle) {
      handleIdle(guild.id, oldState, s);
    }
  });

  // Erreur de flux : @discordjs/voice passe directement en Idle sans emettre stateChange.
  player.on('error', (err) => {
    if (s.destroyed) return;
    const res = s.resource || err?.resource;
    if (!res || s.resource !== res) return;
    const detail = `${s.errText?.() || ''}\n${err?.message || ''}`.trim();
    failTrack(guild.id, res, ytdlp.explainError(detail), s);
  });

  return s;
}

function destroyState(guildId) {
  const s = states.get(guildId);
  if (!s) return;
  s.destroyed = true;
  clearIdle(s);
  killProc(s);
  s.current = null;
  s.resource = null;
  try { s.player.stop(true); } catch {}
  try { s.connection.destroy(); } catch {}
  states.delete(guildId);
}

function cleanupAll() {
  for (const id of [...states.keys()]) destroyState(id);
}

function finishQueue(guildId, finished) {
  const s = states.get(guildId);
  if (!s || s.destroyed) return;
  clearIdle(s);
  killProc(s);
  s.current = null;
  s.resource = null;
  s.errText = null;
  if (finished) send(s, null, `**File terminée.** Je quitte le salon vocal dans 2 minutes.`);
  s.idleTimer = setTimeout(() => {
    const cur = states.get(guildId);
    if (!cur || cur !== s || cur.current) return;
    destroyState(guildId);
  }, IDLE_MS);
  if (s.idleTimer.unref) s.idleTimer.unref();
}

function completeTrack(guildId, { skipped = false, failed = false } = {}) {
  const s = states.get(guildId);
  if (!s || s.destroyed) return;
  clearIdle(s);
  const finished = s.current;
  killProc(s);
  s.current = null;
  s.resource = null;
  s.errText = null;
  if (finished && !failed) {
    if (s.loop === 'track' && !skipped) s.queue.unshift(finished);
    else if (s.loop === 'queue') s.queue.push(finished);
  }
  const next = s.queue.shift();
  if (next) {
    if (finished && next !== finished) send(s, 'Lecture en cours', trackLine(next));
    playTrack(guildId, next);
    return;
  }
  finishQueue(guildId, finished);
}

function handleIdle(guildId, oldState, s = states.get(guildId)) {
  const resource = oldState?.resource;
  if (!s || s.destroyed) return;
  if (!resource || s.resource !== resource) return;
  if (s.skipRequested) {
    s.skipRequested = false;
    completeTrack(guildId, { skipped: true });
    return;
  }
  // playbackDuration compte les paquets Opus reellement lus par le lecteur audio.
  if (!((Number(oldState.playbackDuration) || 0) > 0)) {
    handleNoAudio(guildId, resource, s);
    return;
  }
  completeTrack(guildId, { skipped: false });
}

// Le flux s'est termine avant de produire le moindre son (YouTube bloque, erreur yt-dlp/ffmpeg).
// On attend la fin du processus pour lire son erreur (sinon le texte est vide) avant de signaler l'echec.
function handleNoAudio(guildId, resource, s, exitCode) {
  if (!s || s.destroyed || s.resource !== resource) return;
  let done = false;
  let code = exitCode;
  const finish = () => {
    if (done || s.destroyed || s.resource !== resource) return;
    done = true;
    clearTimeout(timer);
    const raw = s.errText?.() || '';
    const detail = raw.trim() || (code !== undefined && code !== null
      ? `Le processus audio s'est arrete (code ${code}) sans envoyer de son.`
      : 'Flux audio indisponible (aucune donnee recue).');
    failTrack(guildId, resource, ytdlp.explainError(detail), s);
  };
  const proc = s.proc;
  const timer = setTimeout(finish, 1500);
  if (timer.unref) timer.unref();
  const soon = () => { const t = setTimeout(finish, 30); if (t.unref) t.unref(); };
  if (!proc || proc.exitCode != null || proc.signalCode != null) { soon(); return; }
  proc.once('close', (c) => { if (code === undefined || code === null) code = c; soon(); });
}

// YouTube bloque certains serveurs (VPS) : on bascule alors sur SoundCloud.
const YOUTUBE_BLOCK_RE = /Sign in to confirm|not a bot|confirmer que vous n.?tes pas un robot/i;
const NO_AUDIO_RE = /Flux audio indisponible|aucune donnee recue|s'est arrete \(code \d+\)/i;

function shouldFallback(track, detail) {
  const text = String(detail || '');
  return !!track
    && track.provider !== 'soundcloud'
    && !!track.query
    && !/^https?:\/\//i.test(track.query)
    && !track.__fallbackTried
    && (YOUTUBE_BLOCK_RE.test(text) || NO_AUDIO_RE.test(text));
}

function retryOnSoundCloud(guildId, track, s) {
  track.__fallbackTried = true;
  s.pendingFallback = true;
  send(s, null, `**${track.title}**\nYouTube bloque ce serveur. Je cherche la musique sur SoundCloud...`);
  ytdlp.search(track.query, { provider: 'soundcloud' }).then((alt) => {
    if (s.destroyed || !s.pendingFallback) return;
    s.pendingFallback = false;
    if (s.current && s.current !== track) {
      s.queue.unshift(alt);
      return;
    }
    send(s, 'Lecture en cours', trackLine(alt));
    playTrack(guildId, alt);
  }).catch((e) => {
    if (s.destroyed || !s.pendingFallback) return;
    s.pendingFallback = false;
    if (s.current && s.current !== track) {
      s.queue.unshift(track);
      return;
    }
    s.current = null;
    send(s, 'Lecture impossible', `**${track.title}**\nSoundCloud : ${e?.message || 'Aucun résultat.'}`);
    const next = s.queue.shift();
    if (next) {
      send(s, 'Lecture en cours', trackLine(next));
      playTrack(guildId, next);
      return;
    }
    finishQueue(guildId, track);
  });
}

function failTrack(guildId, resource, message, s = states.get(guildId)) {
  if (!s || s.destroyed || s.resource !== resource) return;
  const track = s.current;
  killProc(s);
  s.current = null;
  s.resource = null;
  s.errText = null;
  s.skipRequested = false;
  const detail = message || 'Erreur inconnue.';
  if (shouldFallback(track, detail)) {
    s.current = track;
    return retryOnSoundCloud(guildId, track, s);
  }
  send(s, 'Lecture impossible', `${track ? `**${track.title}**\n` : ''}${detail}`);
  const next = s.queue.shift();
  if (next) {
    send(s, 'Lecture en cours', trackLine(next));
    playTrack(guildId, next);
    return;
  }
  finishQueue(guildId, track);
}

function nextOnOpenError(guildId, track, message, s) {
  s.current = null;
  s.resource = null;
  s.errText = null;
  if (shouldFallback(track, message)) {
    s.current = track;
    return retryOnSoundCloud(guildId, track, s);
  }
  send(s, 'Lecture impossible', `**${track.title}**\n${message}`);
  const next = s.queue.shift();
  if (next) {
    send(s, 'Lecture en cours', trackLine(next));
    playTrack(guildId, next);
    return;
  }
  finishQueue(guildId, track);
}

function playTrack(guildId, track) {
  const s = states.get(guildId);
  if (!s || s.destroyed) return;
  clearIdle(s);
  killProc(s);
  s.current = track;
  s.pendingFallback = false;
  s.resource = null;
  s.errText = null;

  let handle;
  try {
    handle = ytdlp.openStream(track);
  } catch (e) {
    return nextOnOpenError(guildId, track, ytdlp.explainError(e.message), s);
  }

  let resource;
  try {
    // Le volume inline (inlineVolume) sur WebmOpus choisit un chemin FFmpeg dans @discordjs/voice.
    // On demultiplexe donc le WebM nous-memes vers Opus : le volume passe par OpusDecoder/Encoder
    // (opusscript), sans FFmpeg.
    // Les sources sans Opus (SoundCloud) arrivent deja decodees en PCM par FFmpeg (mode raw).
    const prism = handle.mode === 'raw' ? null : loadPrism();
    const demux = prism?.opus?.WebmDemuxer ? new prism.opus.WebmDemuxer() : null;
    if (handle.mode === 'raw') {
      resource = createAudioResource(handle.stream, {
        inputType: StreamType.Raw,
        inlineVolume: true,
        metadata: { track },
      });
    } else if (demux) {
      handle.stream.pipe(demux);
      resource = createAudioResource(demux, {
        inputType: StreamType.Opus,
        inlineVolume: true,
        metadata: { track },
      });
    } else {
      resource = createAudioResource(handle.stream, {
        inputType: StreamType.WebmOpus,
        metadata: { track },
      });
    }
    resource.__started = false;
    if (resource.volume) resource.volume.setVolume(Math.max(0, Math.min(1, s.volume / 100)));
  } catch (e) {
    try { handle.proc.kill('SIGKILL'); } catch {}
    return nextOnOpenError(guildId, track, ytdlp.explainError(e.message), s);
  }

  s.resource = resource;
  s.proc = handle.proc;
  s.errText = () => handle.errorText();

  s.startTimer = setTimeout(() => {
    if (s.destroyed || s.resource !== resource || resource.__started) return;
    const detail = s.errText?.() || '';
    failTrack(guildId, resource, ytdlp.explainError(detail || 'Délai de chargement dépassé (yt-dlp).'), s);
  }, START_TIMEOUT_MS);
  if (s.startTimer.unref) s.startTimer.unref();

  handle.proc.on('error', (e) => console.error('[musique] yt-dlp :', e.message));
  // Filet de securite : si le flux se termine pendant le chargement, aucune transition n'est emise.
  handle.proc.on('close', (code) => {
    const t = setTimeout(() => {
      if (s.destroyed || s.resource !== resource) return;
      if (s.player.state.status !== AudioPlayerStatus.Idle) return;
      handleNoAudio(guildId, resource, s, code);
    }, 250);
    if (t.unref) t.unref();
  });

  try {
    s.player.play(resource);
  } catch (e) {
    failTrack(guildId, resource, ytdlp.explainError(e.message), s);
  }
}

function enqueue({ guild, voiceChannel, textChannel, track }) {
  let s = states.get(guild.id);
  if (!s) s = createState(guild, voiceChannel, textChannel);
  if (s.queue.length >= MAX_QUEUE) return { ok: false, reason: 'full' };
  if (!s.current) {
    playTrack(guild.id, track);
    return { ok: true, started: true };
  }
  s.queue.push(track);
  return { ok: true, started: false, position: s.queue.length + 1 };
}

function pause(guildId) {
  const s = states.get(guildId);
  if (!s || !s.current) return { ok: false, reason: 'empty' };
  const status = s.player.state.status;
  if (status === AudioPlayerStatus.Paused || status === AudioPlayerStatus.AutoPaused) return { ok: false, reason: 'already' };
  if (s.player.pause()) return { ok: true };
  return { ok: false, reason: status === AudioPlayerStatus.Buffering ? 'notready' : 'empty' };
}

function resume(guildId) {
  const s = states.get(guildId);
  if (!s || !s.current) return { ok: false, reason: 'empty' };
  const status = s.player.state.status;
  if (status === AudioPlayerStatus.Playing) return { ok: false, reason: 'already' };
  if (s.player.unpause()) return { ok: true };
  return { ok: false, reason: 'notready' };
}

function skip(guildId) {
  const s = states.get(guildId);
  if (!s || !s.current) return { ok: false, reason: 'empty' };
  if (s.pendingFallback) {
    s.pendingFallback = false;
    s.current = null;
    completeTrack(guildId, { skipped: true });
    return { ok: true };
  }
  s.skipRequested = true;
  const stopped = s.player.stop(true);
  if (!stopped) {
    s.skipRequested = false;
    completeTrack(guildId, { skipped: true });
  }
  return { ok: true };
}

function stop(guildId) {
  if (!states.has(guildId)) return false;
  destroyState(guildId);
  return true;
}

function setVolume(guildId, volume) {
  const s = states.get(guildId);
  if (!s) return { ok: false, reason: 'empty' };
  const v = Math.max(0, Math.min(100, Math.round(Number(volume))));
  s.volume = v;
  try { s.resource?.volume?.setVolume(v / 100); } catch {}
  return { ok: true, volume: v };
}


function setLoop(guildId, mode) {
  const s = states.get(guildId);
  if (!s) return { ok: false, reason: 'empty' };
  s.loop = mode;
  return { ok: true, loop: mode };
}

function shuffle(guildId) {
  const s = states.get(guildId);
  if (!s) return { ok: false, reason: 'empty' };
  for (let i = s.queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [s.queue[i], s.queue[j]] = [s.queue[j], s.queue[i]];
  }
  return { ok: true, count: s.queue.length };
}

function removeAt(guildId, index) {
  const s = states.get(guildId);
  if (!s) return { ok: false, reason: 'empty' };
  const i = Number(index) - 1;
  if (!Number.isInteger(i) || i < 0 || i >= s.queue.length) return { ok: false, reason: 'range', size: s.queue.length };
  const [track] = s.queue.splice(i, 1);
  return { ok: true, track, size: s.queue.length };
}

function clearQueue(guildId) {
  const s = states.get(guildId);
  if (!s) return { ok: false, reason: 'empty' };
  const count = s.queue.length;
  s.queue.length = 0;
  return { ok: true, count };
}

module.exports = {
  MAX_QUEUE,
  IDLE_MS,
  states,
  fmtDuration,
  fmtLong,
  trackLine,
  getState,
  enqueue,
  playTrack,
  pause,
  resume,
  skip,
  stop,
  setVolume,
  setLoop,
  shuffle,
  removeAt,
  clearQueue,
  destroyState,
  cleanupAll,
};
