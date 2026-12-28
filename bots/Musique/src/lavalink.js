const { LavalinkManager } = require('lavalink-client');
const botconfig = require('./botconfig');

// Serveurs Lavalink publics (v4) utilises si aucun serveur perso n'est configure
// (lavalinkHost vide dans Buyer/<numero>/config.js).
const DEFAULT_NODES = [
  // MilloHost : premier choix (serveur public v4 qui accepte la connexion WebSocket).
  { id: 'millohost', host: 'lava-v4.millohost.my.id', port: 443, authorization: 'https://discord.gg/mjS5J2K3ep', secure: true, retryAmount: 100, retryDelay: 10000 },
  // Serenetia : secours ; le serveur public limite les connexions (code 4000), on reessaie moins souvent.
  { id: 'serenetia', host: 'lavalinkv4.serenetia.com', port: 443, authorization: 'https://seretia.link/discord', secure: true, retryAmount: 100, retryDelay: 60000 },
];

const NO_NODE = 'Aucun serveur Lavalink connecté pour le moment. Réessaie dans quelques secondes.';
const LOG_THROTTLE_MS = 30000;

let manager = null;
let idleMs = 2 * 60 * 1000;
let clientRef = null;
let onEmpty = null; // suite automatique (/radio), branchée par music.js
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
  if (/disconnected before secure TLS|secure TLS|\bTLS\b|SSL/i.test(raw)) return 'connexion TLS interrompue';
  if (/ECONNRESET|socket hang up/i.test(raw)) return 'connexion interrompue';
  if (/Too many websocket connections|websocket connections attempt|\b4000\b/i.test(raw)) return 'limite de connexions du serveur public (4000)';
  if (/Unable to connect after (\d+) attempts/i.test(raw)) return `connexion impossible apres ${raw.match(/(\d+)/)?.[1] || ''} essais`;
  return raw.slice(0, 120) || 'erreur inconnue';
}

function disconnectText(txt) {
  const raw = String(txt || '').trim();
  if (raw === '1000') return 'fermeture par le serveur (1000)';
  if (raw === '1006') return 'connexion perdue (1006)';
  if (raw === '4000' || /Too many websocket connections/i.test(raw)) return 'limite de connexions du serveur public (4000)';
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
  idleMs = botconfig.get().idleMinutes * 60 * 1000; // lu une fois : changer ce réglage demande un redémarrage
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
        onEmptyQueue: { destroyAfterMs: idleMs, autoPlayFunction: async (player, last) => { try { await onEmpty?.(player, last); } catch (e) { console.error('[musique] suite automatique :', e?.message || e); } } },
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
  // "connect" est emis des que /v4/info repond, avant la session WebSocket : on attend le message "ready".
  m.nodeManager.on('raw', (node, payload) => {
    if (payload?.op !== 'ready') return;
    const host = node?.options?.host || node?.host || '';
    logThrottled('warn', `ready:${node?.id || ''}`, `[musique] Lavalink pret : ${node?.id || ''}${host ? ` (${host})` : ''}`);
  });
  m.nodeManager.on('disconnect', (node, reason) => {
    const code = Number(reason?.code);
    const rawReason = typeof reason === 'string' ? reason : String(reason?.reason || reason?.message || '');
    const isLimit = code === 4000 || /Too many websocket connections/i.test(rawReason);
    const txt = isLimit ? '4000' : (rawReason || (code ? String(code) : ''));
    const nodeId = node?.options?.id || node?.id || '';
    const others = connectedNodes().filter((n) => (n.options?.id || n.id) !== nodeId).length;
    const action = isLimit && others ? 'bascule sur un autre serveur' : 'reconnexion automatique';
    const key = isLimit ? `disconnect:${node?.id || ''}:4000` : `disconnect:${node?.id || ''}`;
    logThrottled('warn', key, `[musique] Lavalink deconnecte (${node?.id || ''}) : ${disconnectText(txt)} - ${action}`);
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

// Nodes vraiment prets (connectes, /v4/info recu et session WebSocket "ready").
function connectedNodes() {
  if (!manager) return [];
  try {
    return (manager.nodeManager.leastUsedNodes() || []).filter((n) => n && n.connected && !!n.info && !!n.sessionId);
  } catch {
    return [];
  }
}

function getNode() {
  return connectedNodes()[0] || null;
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
  if (/age[ -]?restricted|age verification|confirm your age|18\+|adult|mature content/i.test(raw)) return 'Contenu réservé aux adultes : impossible à lire sans compte.';
  if (/403|forbidden/i.test(raw)) return 'La source refuse la lecture (403).';
  if (/429|rate ?limit|too many/i.test(raw)) return 'Le serveur Lavalink est surchargé, réessaie dans un instant.';
  return raw.slice(0, 200);
}

// Cherche un titre ou un lien via Lavalink. Renvoie une piste prete pour music.enqueue().
async function search(query, requester) {
  const q = String(query ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) throw new Error('Indique un titre, un artiste ou un lien.');
  if (!manager) throw new Error("Le bot musique n'est pas encore prêt. Réessaie dans un instant.");
  const nodes = connectedNodes();
  if (!nodes.length) throw new Error(NO_NODE);
  let res = null;
  let firstError = null;
  let used = null;
  for (const node of nodes) {
    try {
      res = await node.search(manager.utils.transformQuery({ query: q }), requester);
      used = node;
      firstError = null;
      break;
    } catch (e) {
      firstError = e;
    }
  }
  const firstRes = res;
  let raw = pickTrack(res);
  if (!raw && !firstError && !looksLikeUrl(q)) {
    // Deuxieme essai sur SoundCloud (sur chaque node pret) si la recherche YouTube ne donne rien.
    for (const node of [used, ...nodes].filter((n, i, arr) => n && arr.indexOf(n) === i)) {
      try {
        res = await node.search(manager.utils.transformQuery({ query: q, source: 'soundcloud' }), requester);
        raw = pickTrack(res);
        if (raw) break;
      } catch {}
    }
  }
  if (!raw) {
    if (firstError) throw new Error(explainError(firstError));
    const failed = [res, firstRes].find((r) => r?.loadType === 'error' || r?.exception);
    if (failed) throw new Error(explainError(failed.exception?.message || failed.exception || 'Erreur Lavalink'));
    throw new Error('Aucun résultat trouvé.');
  }
  return toDisplay(raw);
}

// Comme search(), mais renvoie plusieurs resultats (pour /search). Pas de repli
// SoundCloud si la recherche YouTube renvoie au moins une piste.
async function searchMany(query, requester, limit = 5) {
  const q = String(query ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) throw new Error('Indique un titre, un artiste ou un lien.');
  if (!manager) throw new Error("Le bot musique n'est pas encore prêt. Réessaie dans un instant.");
  const nodes = connectedNodes();
  if (!nodes.length) throw new Error(NO_NODE);
  let res = null;
  let firstError = null;
  for (const node of nodes) {
    try {
      res = await node.search(manager.utils.transformQuery({ query: q }), requester);
      firstError = null;
      break;
    } catch (e) {
      firstError = e;
    }
  }
  let tracks = Array.isArray(res?.tracks) ? res.tracks.filter((t) => t && t.info) : [];
  if (!tracks.length && !firstError && !looksLikeUrl(q)) {
    for (const node of nodes) {
      try {
        const r = await node.search(manager.utils.transformQuery({ query: q, source: 'soundcloud' }), requester);
        tracks = Array.isArray(r?.tracks) ? r.tracks.filter((t) => t && t.info) : [];
        if (tracks.length) break;
      } catch {}
    }
  }
  if (!tracks.length) {
    if (firstError) throw new Error(explainError(firstError));
    throw new Error('Aucun résultat trouvé.');
  }
  return tracks.slice(0, Math.max(1, limit)).map(toDisplay);
}

// Musiques proches d'une piste, pour la suite automatique : le mix YouTube de la vidéo, sinon d'autres titres du même artiste.
async function related(track, requester) {
  const info = track?.info || {};
  const node = getNode();
  if (!manager || !node) return [];
  const ask = async (query) => {
    const res = await node.search(manager.utils.transformQuery(query), requester).catch(() => null);
    return (Array.isArray(res?.tracks) ? res.tracks : []).filter((t) => t?.info && !t.info.isStream);
  };
  if (info.sourceName === 'youtube' && info.identifier) {
    const mix = await ask({ query: `https://www.youtube.com/watch?v=${info.identifier}&list=RD${info.identifier}` });
    if (mix.length > 1) return mix;
  }
  const artist = String(info.author || '').replace(/ - topic$/i, '').trim();
  if (!artist) return [];
  return ask({ query: artist, ...(info.sourceName === 'soundcloud' ? { source: 'soundcloud' } : {}) });
}

// Libere les players et les connexions Lavalink quand le manager arrete le bot.
function cleanup() {
  const m = manager;
  if (!m) return;
  for (const node of [...m.nodeManager.nodes.values()]) {
    try {
      if (node.connected) { node.destroy('Arret du bot', true); continue; }
      // Serveur en attente de reconnexion : sans ça, il se reconnectait en boucle après l'arrêt du bot.
      const ws = node.socket;
      node.resetReconnectionAttempts();
      node.socket = null;
      m.nodeManager.nodes.delete(node.id);
      if (!ws) continue;
      ws.removeAllListeners();
      ws.on('error', () => {}); // couper une connexion en cours émet une erreur : sans écoute, tout le manager s'arrêtait
      ws.terminate();
    } catch {}
  }
}

module.exports = {
  idleMinutes: () => Math.round(idleMs / 60000),
  DEFAULT_NODES,
  NO_NODE,
  attach,
  getManager,
  connectedNodes,
  getNode,
  isReady,
  toDisplay,
  explainError,
  nodeErrorText,
  disconnectText,
  search,
  related,
  setOnEmpty: (fn) => { onEmpty = fn; },
  searchMany,
  cleanup,
};
