const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const botconfig = require('./botconfig');

const MAX_OUTPUT = 8 * 1024 * 1024;
const BIN_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';

let cachedBinary = null;
let cachedFfmpeg;

// Binaire yt-dlp installe avec la dependance youtube-dl-exec (ou YTDLP_PATH / PATH).
function binary() {
  if (cachedBinary) return cachedBinary;
  if (process.env.YTDLP_PATH) {
    cachedBinary = process.env.YTDLP_PATH;
    return cachedBinary;
  }
  try {
    const pkg = require.resolve('youtube-dl-exec/package.json');
    const candidate = path.join(path.dirname(pkg), 'bin', BIN_NAME);
    if (fs.existsSync(candidate)) {
      cachedBinary = candidate;
      return cachedBinary;
    }
  } catch {}
  cachedBinary = BIN_NAME;
  return cachedBinary;
}

// Binaire FFmpeg : FFMPEG_PATH, puis ffmpeg-static (installe avec npm install), puis PATH.
function ffmpegBinary() {
  if (cachedFfmpeg !== undefined) return cachedFfmpeg;
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    cachedFfmpeg = process.env.FFMPEG_PATH;
    return cachedFfmpeg;
  }
  try {
    const p = require('ffmpeg-static');
    if (typeof p === 'string' && fs.existsSync(p)) {
      cachedFfmpeg = p;
      return cachedFfmpeg;
    }
  } catch {}
  cachedFfmpeg = 'ffmpeg';
  return cachedFfmpeg;
}

// Fichier cookies optionnel : cookiesFile dans config.js ou cookies.txt dans le dossier du bot.
function cookieArgs() {
  const cfg = botconfig.get();
  const candidates = [];
  if (cfg.cookiesFile) candidates.push(path.resolve(cfg.cookiesFile));
  candidates.push(path.join(__dirname, '..', 'cookies.txt'));
  for (const file of candidates) {
    if (file && fs.existsSync(file)) return ['--cookies', file];
  }
  return [];
}

function cleanText(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[`*_~|>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
}

// Transforme le stderr de yt-dlp / ffmpeg en message clair pour l'utilisateur.
function explainError(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return 'Erreur inconnue.';
  if (/Sign in to confirm|not a bot|confirm you.?re not a bot/i.test(raw)) {
    return "YouTube demande une verification (Sign in to confirm you're not a bot). Ajoute un fichier cookies.txt dans le dossier du bot ou renseigne cookiesFile dans config.js.";
  }
  if (/age.?(?:restricted|gated)|confirm your age/i.test(raw)) {
    return "Video soumise a une limite d'age : ajoute cookies.txt ou renseigne cookiesFile dans config.js.";
  }
  if (/Requested format is not available|No video formats found|format is not available/i.test(raw)) {
    return "Aucun format audio compatible n'est disponible pour cette video.";
  }
  if (/Unsupported URL|is not a valid URL|Unable to extract|Invalid URL/i.test(raw)) {
    return "Lien ou recherche invalide : verifie l'URL.";
  }
  if (/Video unavailable|Private video|This video is unavailable|has been removed|account associated/i.test(raw)) {
    return 'Video indisponible ou privee.';
  }
  if (/spawn .*ffmpeg.* ENOENT|ffmpeg.*introuvable/i.test(raw)) {
    return "FFmpeg est introuvable : lance npm install a la racine du manager (ffmpeg-static) ou installe ffmpeg.";
  }
  if (/ENOENT|spawn .* ENOENT/i.test(raw)) {
    return "yt-dlp est introuvable : relance npm install a la racine du manager.";
  }
  const line = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || 'Erreur inconnue.';
  return line.replace(/^ERROR:\s*/i, '').slice(0, 180);
}

function parseJson(output) {
  const text = String(output || '').trim();
  if (!text) throw new Error('Reponse vide de yt-dlp.');
  try { return JSON.parse(text); } catch {}
  const start = text.indexOf('{');
  if (start !== -1) {
    try { return JSON.parse(text.slice(start)); } catch {}
  }
  throw new Error('Reponse illisible de yt-dlp.');
}

function run(args, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    execFile(binary(), args, {
      timeout: timeoutMs,
      maxBuffer: MAX_OUTPUT,
      windowsHide: true,
    }, (err, stdout, stderr) => {
      if (err) {
        const message = err.killed
          ? 'yt-dlp a mis trop de temps à répondre.'
          : explainError(stderr || err.message);
        const e = new Error(message);
        e.timedOut = !!err.killed;
        return reject(e);
      }
      resolve(String(stdout || ''));
    });
  });
}

function isYoutube(entry) {
  const key = String(entry?.ie_key || entry?.extractor_key || entry?.extractor || '');
  const url = String(entry?.webpage_url || entry?.original_url || entry?.url || '');
  return /youtube/i.test(key) || /(?:youtube\.com|youtu\.be)/i.test(url);
}

function isSoundCloud(entry) {
  const key = String(entry?.ie_key || entry?.extractor_key || entry?.extractor || '');
  const url = String(entry?.webpage_url || entry?.original_url || entry?.url || '');
  return /soundcloud/i.test(key) || /soundcloud\.com/i.test(url);
}

function toTrack(entry, provider) {
  if (!entry || typeof entry !== 'object') return null;
  const id = String(entry.id || '');
  const webpage = entry.webpage_url || entry.original_url || '';
  const src = provider || (isSoundCloud(entry) ? 'soundcloud' : 'youtube');
  let url = /^https?:\/\//i.test(webpage) ? webpage : '';
  if (src === 'youtube') {
    if (isYoutube(entry) && /^[\w-]{11}$/.test(id)) {
      url = `https://www.youtube.com/watch?v=${id}`;
    } else if (!url && /^https?:\/\//i.test(entry.url || '')) {
      url = entry.url;
    }
  } else if (!url && /^https?:\/\/soundcloud\.com\//i.test(entry.url || '')) {
    url = entry.url;
  }
  const thumbnail = entry.thumbnail
    || (Array.isArray(entry.thumbnails) ? [...entry.thumbnails].reverse().find((t) => t?.url)?.url : '')
    || '';
  return {
    id,
    provider: src,
    url,
    title: cleanText(entry.title || 'Sans titre') || 'Sans titre',
    author: cleanText(entry.channel || entry.uploader || entry.creator || ''),
    duration: Number(entry.duration) || 0,
    thumbnail: String(thumbnail || ''),
    isLive: !!entry.is_live,
  };
}

async function searchYoutube(q, timeoutMs) {
  const isUrl = /^https?:\/\//i.test(q);
  const args = isUrl
    ? [q, '--dump-single-json', '--no-playlist', '--skip-download', '--no-warnings', ...cookieArgs()]
    : [`ytsearch1:${q}`, '--dump-single-json', '--flat-playlist', '--no-playlist', '--no-warnings', ...cookieArgs()];
  const out = await run(args, timeoutMs);
  const json = parseJson(out);
  const entry = Array.isArray(json?.entries) ? json.entries.find(Boolean) : json;
  const track = toTrack(entry, 'youtube');
  if (!track || !track.url) throw new Error('Aucun resultat trouve.');
  return track;
}

function normalizeText(value) {
  return cleanText(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// Classe les resultats SoundCloud : le titre qui correspond le mieux a la recherche passe en premier.
function rankSoundCloud(entries, q) {
  const words = normalizeText(q).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const target = normalizeText(q);
  const scored = [];
  let index = 0;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const title = normalizeText(entry.title);
    let score = 0;
    if (title === target) score += 6;
    else if (title.startsWith(target)) score += 3;
    for (const w of words) {
      if (new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(title)) score += 2;
      else if (title.includes(w)) score += 1;
    }
    scored.push({ entry, score, index: index++ });
  }
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((s) => s.entry);
}

// Certaines pistes SoundCloud sont protegees par DRM : on verifie que yt-dlp peut les lire
// avant de choisir le resultat.
const SOUNDCLOUD_FORMAT = 'bestaudio[format_id!*=preview]';

async function soundCloudPlayable(track, timeoutMs) {
  await run([track.url, '--get-url', '-f', SOUNDCLOUD_FORMAT, '--no-playlist', '--no-warnings', ...cookieArgs()], timeoutMs);
}

async function searchSoundCloud(q, timeoutMs) {
  const isUrl = /^https?:\/\//i.test(q);
  const args = isUrl
    ? [q, '--dump-single-json', '--no-playlist', '--skip-download', '--no-warnings', ...cookieArgs()]
    : [`scsearch5:${q}`, '--dump-single-json', '--flat-playlist', '--no-playlist', '--no-warnings', ...cookieArgs()];
  const out = await run(args, timeoutMs);
  const json = parseJson(out);
  const entries = Array.isArray(json?.entries) ? json.entries : [json];
  const ordered = isUrl ? entries.filter(Boolean).slice(0, 1) : rankSoundCloud(entries, q).slice(0, 4);
  let lastErr = null;
  for (const entry of ordered) {
    const track = toTrack(entry, 'soundcloud');
    if (!track || !track.url) continue;
    try {
      await soundCloudPlayable(track, timeoutMs);
      return track;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Aucun resultat trouve sur SoundCloud.');
}

// Recherche YouTube (ytsearch1) ou lecture d'un lien direct.
// Si YouTube echoue sur une recherche texte, essaie SoundCloud.
async function search(query, { timeoutMs = 30000, provider } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('Indique un titre, un artiste ou un lien.');
  if (provider === 'soundcloud') return searchSoundCloud(q, timeoutMs);
  const isUrl = /^https?:\/\//i.test(q);
  if (isUrl && /^https?:\/\/[^/]*soundcloud\.com/i.test(q)) return searchSoundCloud(q, timeoutMs);
  try {
    return await searchYoutube(q, timeoutMs);
  } catch (e) {
    if (provider === 'youtube' || isUrl) throw e;
    try {
      return await searchSoundCloud(q, timeoutMs);
    } catch {
      throw e;
    }
  }
}

// Ouvre un flux audio Opus/WebM sur stdout pour YouTube (pas besoin de FFmpeg).
function openYoutubeStream(url) {
  const args = [
    '-f', 'bestaudio[acodec=opus][ext=webm]',
    '-o', '-',
    '--no-playlist',
    '--no-warnings',
    '--quiet',
    '--no-progress',
    ...cookieArgs(),
    url,
  ];
  const proc = spawn(binary(), args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  proc.stderr?.on('data', (chunk) => {
    if (stderr.length < 4000) stderr += chunk.toString();
  });
  proc.on('error', (e) => {
    if (stderr.length < 4000) stderr += `\n${e?.message || e}`;
  });
  proc.on('close', (code) => {
    if (code && !stderr.trim()) stderr = `yt-dlp s'est arrete (code ${code}).`;
  });
  return {
    stream: proc.stdout,
    proc,
    errorText: () => stderr.slice(0, 4000),
    mode: 'webm',
  };
}

// Ouvre un flux PCM 48 kHz stéréo (SoundCloud et autres sources sans Opus/WebM).
// yt-dlp telecharge l'audio (AAC/m4a) et FFmpeg le decode en PCM ; @discordjs/voice
// le reencode ensuite en Opus avec opusscript (pas besoin de libopus dans FFmpeg).
function openRawStream(url) {
  const ff = spawn(ffmpegBinary(), [
    '-hide_banner', '-loglevel', 'error',
    '-i', 'pipe:0',
    '-f', 's16le', '-ar', '48000', '-ac', '2',
    'pipe:1',
  ], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const yt = spawn(binary(), [
    '--quiet', '--no-warnings', '--no-progress',
    '-f', SOUNDCLOUD_FORMAT,
    '-o', '-',
    ...cookieArgs(),
    url,
  ], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  const add = (chunk) => {
    if (stderr.length < 4000) stderr += chunk.toString();
  };
  yt.stderr?.on('data', add);
  ff.stderr?.on('data', add);
  yt.on('error', (e) => {
    add(`\nspawn yt-dlp: ${e?.message || e}`);
    try { ff.stdin?.end(); } catch {}
  });
  ff.on('error', (e) => {
    add(`\nspawn ffmpeg: ${e?.message || e}`);
    try { yt.kill('SIGKILL'); } catch {}
  });
  yt.stdout?.on('error', () => {});
  ff.stdin?.on('error', () => {});
  yt.stdout?.pipe(ff.stdin);
  yt.on('close', (code) => {
    if (code && !stderr.trim()) add(`yt-dlp s'est arrete (code ${code}).`);
    try { ff.stdin?.end(); } catch {}
  });
  ff.on('close', (code) => {
    if (code && !stderr.trim()) add(`ffmpeg s'est arrete (code ${code}).`);
    try { yt.kill('SIGKILL'); } catch {}
  });
  const originalKill = ff.kill.bind(ff);
  ff.kill = (signal) => {
    try { yt.kill(signal); } catch {}
    return originalKill(signal);
  };
  return {
    stream: ff.stdout,
    proc: ff,
    errorText: () => stderr.slice(0, 4000),
    mode: 'raw',
  };
}

// Ouvre un flux audio pour une piste : Opus/WebM pour YouTube, PCM via FFmpeg sinon.
function openStream(input) {
  const track = typeof input === 'string' ? { url: input, provider: 'youtube' } : (input || {});
  const url = track.url || '';
  if (track.provider === 'soundcloud' || /^https?:\/\/[^/]*soundcloud\.com/i.test(url)) {
    return openRawStream(url);
  }
  return openYoutubeStream(url);
}

module.exports = {
  binary,
  ffmpegBinary,
  cookieArgs,
  explainError,
  parseJson,
  toTrack,
  search,
  openStream,
};
