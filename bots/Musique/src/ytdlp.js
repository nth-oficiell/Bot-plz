const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const botconfig = require('./botconfig');

const MAX_OUTPUT = 8 * 1024 * 1024;
const BIN_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';

let cachedBinary = null;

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

// Transforme le stderr de yt-dlp en message clair pour l'utilisateur.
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
    return "Aucun format audio Opus (WebM) n'est disponible pour cette video.";
  }
  if (/Unsupported URL|is not a valid URL|Unable to extract|Invalid URL/i.test(raw)) {
    return "Lien ou recherche invalide : verifie l'URL.";
  }
  if (/Video unavailable|Private video|This video is unavailable|has been removed|account associated/i.test(raw)) {
    return 'Video indisponible ou privee.';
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

function toTrack(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = String(entry.id || '');
  const webpage = entry.webpage_url || entry.original_url || '';
  let url = /^https?:\/\//i.test(webpage) ? webpage : '';
  if (isYoutube(entry) && /^[\w-]{11}$/.test(id)) {
    url = `https://www.youtube.com/watch?v=${id}`;
  } else if (!url && /^https?:\/\//i.test(entry.url || '')) {
    url = entry.url;
  }
  const thumbnail = entry.thumbnail
    || (Array.isArray(entry.thumbnails) ? [...entry.thumbnails].reverse().find((t) => t?.url)?.url : '')
    || '';
  return {
    id,
    url,
    title: cleanText(entry.title || 'Sans titre') || 'Sans titre',
    author: cleanText(entry.channel || entry.uploader || entry.creator || ''),
    duration: Number(entry.duration) || 0,
    thumbnail: String(thumbnail || ''),
    isLive: !!entry.is_live,
  };
}

// Recherche YouTube (ytsearch1) ou lecture d'un lien direct.
async function search(query, { timeoutMs = 30000 } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('Indique un titre, un artiste ou un lien.');
  const isUrl = /^https?:\/\//i.test(q);
  const args = isUrl
    ? [q, '--dump-single-json', '--no-playlist', '--skip-download', '--no-warnings', ...cookieArgs()]
    : [`ytsearch1:${q}`, '--dump-single-json', '--flat-playlist', '--no-playlist', '--no-warnings', ...cookieArgs()];
  const out = await run(args, timeoutMs);
  const json = parseJson(out);
  const entry = Array.isArray(json?.entries) ? json.entries.find(Boolean) : json;
  const track = toTrack(entry);
  if (!track || !track.url) throw new Error('Aucun resultat trouve.');
  return track;
}

// Ouvre un flux audio Opus/WebM sur stdout (pas besoin de FFmpeg).
function openStream(url) {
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
  return {
    stream: proc.stdout,
    proc,
    errorText: () => stderr.slice(0, 4000),
  };
}

module.exports = { binary, cookieArgs, explainError, parseJson, toTrack, search, openStream };
