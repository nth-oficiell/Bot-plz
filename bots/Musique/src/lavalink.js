const { LavalinkManager } = require('lavalink-client');
const botconfig = require('./botconfig');

// Serveurs Lavalink publics (v4) utilises si aucun serveur perso n'est configure
// (lavalinkHost vide dans Buyer/<numero>/config.js).
const DEFAULT_NODES = [
  { id: 'serenetia', host: 'lavalinkv4.serenetia.com', port: 443, authorization: 'https://seretia.link/discord', secure: true, retryAmount: 100, retryDelay: 10000 },
];

const NO_NODE = 'Aucun serveur Lavalink connecte pour le moment. Reessaie dans quelques secondes.';
const LOG_THROTTLE_MS = 30000;

let manager = null;
let clientRef = null;
const lastLog = new Map();

// Evite de remplir les logs quand un serveur public tombe en boucle.
function logThrottled(kind, key, message) {
  const now = Date.now();
  if (now - (lastLog.get(key) || 0) < LOG_THROTTLE_MS) return;
  lastLog.set(key, now);
  if (kind === 'error') console.error(message);
  else console.warn(message);
}

function nodeErrorText(error) {
  const raw = String(error?.message || error || '').trim();
  if (/Unexpected server response: 502|\b502\b/.test(raw)) return 'serveur indisponible (502)';
  if (/Unexpected server response: 403|\b403\b/.test(raw)) return 'acces refuse (403)';
  if (/ENOTFOUND|EAI_AGAIN/i.test(raw)) return 'adresse introuvable';
  if (/ECONNREFUSED/i.test(raw)) return 'connexion refusee';
  if (/ETIMEDOUT|timeout/i.test(raw)) return 'delai depasse';
  if (/ECONNRESET|socket hang up/i.test(raw)) return 'connexion interrompue';
  if (/Unable to connect after (\d+) attempts/i.test(raw)) return `connexion impossible apres ${raw.match(/(\d+)/)?.[1] || ''} essais`;
  return raw.slice(0, 120) || 'erreur inconnue';
}

function disconnectText(txt) {
  const raw = String(txt || '').trim();
  if (raw === '1000') return 'fermeture par le serveur (1000)';
  if (raw === '1006') return 'connexion perdue (1006)';
  if (raw === '4000') return 'limite de connexions du serveur public (4000)';
  return raw ? raw.slice(0, 120) : 'connexion perdue';
}

function nodesFromConfig() {
  const cfg = botconfig.get();
  if (cfg.lavalinkHost) {
    return [{
      id: 'perso',
      host: String(cfg.lavalinkHost).trim(),
      port: Number(cfg.lavalinkPort) || 2333,
      authorization: String(cfg.lavalinkPassword || ''),
      secure: cfg.lavalinkSecure === true || cfg.lavalinkSecure === 'true',
      retryAmount: 100,
      retryDelay: 10000,
    }];
  }
  return DEFAULT_NODES.map((n) => ({ ...n }));
}

// Cree le manager Lavalink et connecte les nodes. A appeler quand le bot Discord est pret.
function attach(client) {
  if (manager || !client || !client.user) return manager;
  clientRef = client;
  let m;
  try {
    m = new LavalinkManager({
      nodes: nodesFromConfig(),
      sendToShard: (guildId, payload) => {
        const guild = client.guilds?.cache?.get?.(guildId);
        const shard = guild?.shard || client.ws?.shards?.first?.();
        if (shard?.send) shard.send(payload);
      },
      autoSkip: true,
      autoMove: true,
      catchLifeCycleRejections: true,
      client: { id: String(client.user.id), username: String(client.user.username || 'Musique') },
      playerOptions: {
        defaultSearchPlatform: 'ytsearch',
        volumeDecrementer: 1,
        useUnresolvedData: true,
        onDisconnect: { autoReconnect: true, destroyPlayer: false },
        onEmptyQueue: { destroyAfterMs: 2 * 60 * 1000 },
      },
      queueOptions: { maxPreviousTracks: 5 },
    });
  } catch (e) {
    clientRef = null;
    throw new Error(`Configuration Lavalink invalide : ${e?.message || e}. Verifie lavalinkHost, lavalinkPort, lavalinkPassword et lavalinkSecure (port 443 obligatoire si lavalinkSecure est true).`);
  }
  manager = m;
  client.on?.('raw', (data) => {
    try { m.sendRawData(data); } catch (e) { console.error('[musique] raw :', e?.message || e); }
  });
  m.nodeManager.on('error', (node, error) => {
    logThrottled('error', `error:${node?.id || ''}`, `[musique] Lavalink ${node?.id || ''} : ${nodeErrorText(error)}`);
  });
  m.nodeManager.on('connect', (node) => {
    logThrottled('warn', `connect:${node?.id || ''}`, `[musique] Lavalink connecte : ${node?.id || ''}`);
  });
  m.nodeManager.on('disconnect', (node, reason) => {
    const txt = typeof reason === 'string' ? reason : (reason?.message || reason?.code || '');
    logThrottled('warn', `disconnect:${node?.id || ''}`, `[musique] Lavalink deconnecte (${node?.id || ''}) : ${disconnectText(txt)} - reconnexion automatique`);
  });
  try {
    Promise.resolve(m.init({ id: String(client.user.id), username: String(client.user.username || 'Musique') }))
      .catch((e) => console.error('[musique] Lavalink init :', e?.message || e));
  } catch (e) {
    console.error('[musique] Lavalink init :', e?.message || e);
  }
  return m;
}

function getManager() {
  return manager;
}

function getNode() {
  if (!manager) return null;
  try {
    // Un node n'est vraiment pret qu'apres /v4/info (info) et le message "ready" (sessionId).
    return manager.nodeManager.leastUsedNodes().find((n) => n.connected && !!n.info && !!n.sessionId) || null;
  } catch {
    return null;
  }
}

function isReady() {
  return !!getNode();
}

function looksLikeUrl(value) {
  return /^https?:\/\//i.test(value);
}

function pickTrack(res) {
  const tracks = Array.isArray(res?.tracks) ? res.tracks : [];
  return tracks.find((t) => t && t.info) || null;
}

// Transforme une piste Lavalink en objet simple utilise par les commandes.
function toDisplay(track) {
  if (!track) return null;
  if (track.__raw) return track;
  const info = track.info || {};
  return {
    id: String(info.identifier || ''),
    provider: String(info.sourceName || 'lavalink'),
    url: String(info.uri || ''),
    title: String(info.title || 'Sans titre'),
    author: String(info.author || ''),
    duration: Math.round((Number(info.duration) || 0) / 1000),
    thumbnail: String(info.artworkUrl || ''),
    isLive: !!info.isStream,
    __raw: track,
  };
}

function explainError(e) {
  const raw = String(e?.message || e || '').trim();
  if (!raw) return 'Erreur inconnue.';
  if (/no matching track|no results|no tracks? found|empty/i.test(raw)) return 'Aucun résultat trouvé.';
  if (/no available node|no node|no lavalink node|not connected|node is either not ready|no useable/i.test(raw)) return NO_NODE;
  if (/sign in|not a bot|confirm you|login required|requires login/i.test(raw)) return 'La source demande une connexion (YouTube bloque le serveur Lavalink).';
  if (/unavailable|private video|not available|removed|deleted/i.test(raw)) return 'Vidéo ou musique indisponible.';
  if (/age/i.test(raw)) return 'Contenu réservé aux adultes : impossible à lire sans compte.';
  if (/403|forbidden/i.test(raw)) return 'La source refuse la lecture (403).';
  if (/429|rate ?limit|too many/i.test(raw)) return 'Le serveur Lavalink est surchargé, réessaie dans un instant.';
  return raw.slice(0, 200);
}

// Cherche un titre ou un lien via Lavalink. Renvoie une piste prete pour music.enqueue().
async function search(query, requester) {
  const q = String(query ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) throw new Error('Indique un titre, un artiste ou un lien.');
  if (!manager) throw new Error("Le bot musique n'est pas encore prêt. Réessaie dans un instant.");
  const node = getNode();
  if (!node) throw new Error(NO_NODE);
  let res = null;
  let firstError = null;
  try {
    res = await node.search(manager.utils.transformQuery({ query: q }), requester);
  } catch (e) {
    firstError = e;
  }
  const firstRes = res;
  let raw = pickTrack(res);
  if (!raw && !firstError && !looksLikeUrl(q)) {
    // Deuxieme essai sur SoundCloud si la recherche YouTube ne donne rien.
    try {
      res = await node.search(manager.utils.transformQuery({ query: q, source: 'soundcloud' }), requester);
      raw = pickTrack(res);
    } catch {}
  }
  if (!raw) {
    if (firstError) throw new Error(explainError(firstError));
    const failed = [res, firstRes].find((r) => r?.loadType === 'error' || r?.exception);
    if (failed) throw new Error(explainError(failed.exception?.message || failed.exception || 'Erreur Lavalink'));
    throw new Error('Aucun résultat trouvé.');
  }
  return toDisplay(raw);
}

// Libere les players et les connexions Lavalink quand le manager arrete le bot.
function cleanup() {
  const m = manager;
  if (!m) return;
  try {
    Promise.resolve(m.nodeManager.disconnectAll(false, true)).catch(() => {});
  } catch {}
}

module.exports = {
  DEFAULT_NODES,
  NO_NODE,
  attach,
  getManager,
  getNode,
  isReady,
  toDisplay,
  explainError,
  nodeErrorText,
  disconnectText,
  search,
  cleanup,
};
