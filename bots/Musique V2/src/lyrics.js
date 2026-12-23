// Recherche de paroles via lrclib.net (API publique et gratuite, sans cle).
// Independant de Lavalink : fonctionne meme sur les serveurs publics sans plugin paroles.
const ENDPOINT = 'https://lrclib.net/api/search';
const TIMEOUT_MS = 8000;

function cleanLine(line) {
  // Retire les horodatages de type [00:12.34] des paroles synchronisees.
  return String(line).replace(/\[\d+:\d{2}(?:\.\d+)?\]/g, '').trim();
}

// `track` : objet renvoye par lavalink.toDisplay (title, author).
async function fetchLyrics(track) {
  const title = String(track?.title || '').trim();
  if (!title) return null;
  const params = new URLSearchParams({ track_name: title });
  if (track?.author) params.set('artist_name', String(track.author).trim());

  let res;
  try {
    res = await fetch(`${ENDPOINT}?${params.toString()}`, {
      headers: { 'User-Agent': 'Musique Discord Bot (https://discord.gg/qc66WNmGfx)' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  let list;
  try {
    list = await res.json();
  } catch {
    return null;
  }
  if (!Array.isArray(list) || !list.length) return null;

  const hit = list.find((x) => x?.plainLyrics) || list.find((x) => x?.syncedLyrics) || null;
  const raw = hit?.plainLyrics || hit?.syncedLyrics;
  if (!raw) return null;

  const text = String(raw)
    .split('\n')
    .map(cleanLine)
    .join('\n')
    .trim();
  return text ? { text, artist: hit.artistName || track.author || '' } : null;
}

module.exports = { fetchLyrics };
