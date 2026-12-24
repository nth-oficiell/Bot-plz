const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Events, Options } = require('discord.js');
const botconfig = require('./botconfig');

// Tokens des bots emetteurs, propres a chaque membre (cle = id Discord du membre).
// Chaque membre ajoute ses propres tokens depuis son panel ; seuls ses bots envoient les MP.
// Le token du bot Multibot lui-meme (config.js) est accepte : son client deja connecte est adopte
// comme bot emetteur, sans ouvrir une deuxieme connexion.
// offByUser : tokens que le membre a decoches dans le menu (bots desactives pour l'envoi).
const FILE = path.join(botconfig.dataDir(), 'senders.json');
// Delai max pour qu'un bot emetteur se connecte (REST + WebSocket + ClientReady).
const LOGIN_TIMEOUT_MS = Math.max(100, Number(process.env.DMALL_CONNECT_TIMEOUT_MS) || 15000);
// Delai max laisse a un bot deja en ligne pour se reconnecter avant de le detruire.
const RECONNECT_TIMEOUT_MS = Math.max(100, Number(process.env.DMALL_RECONNECT_TIMEOUT_MS) || 15000);
// Connexions des bots emetteurs limitees en parallele : importer beaucoup de tokens ne bloque plus Multibot.
const CONNECT_CONCURRENCY = 3;
// Si Discord est injoignable (timeouts reseau a la suite), on marque les bots en attente hors ligne
// au lieu de les laisser tourner en boucle de reconnexion pendant des minutes.
const NETWORK_FAILURE_LIMIT = 3;
const TOKEN_RE = /^[A-Za-z0-9_.-]{30,}$/;
const BASE_INTENTS = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers];
// Intent Presence optionnel : sert au filtre « membres en ligne » (repli sans si refuse par Discord).
const PRESENCE_INTENTS = [...BASE_INTENTS, GatewayIntentBits.GuildPresences];
// Dernier repli sans aucun intent privilegie : le bot se connecte quand meme et envoie par REST
// (les membres sont alors recuperes par REST dans le panneau).
const LIGHT_INTENTS = [GatewayIntentBits.Guilds];
const INTENT_TIERS = [PRESENCE_INTENTS, BASE_INTENTS, LIGHT_INTENTS];

function isDisallowedIntents(e) {
  const msg = String(e?.message || e || '');
  const code = Number(e?.code ?? e?.rawError?.code ?? 0);
  return code === 4014 || /disallowed intents|privileged intent/i.test(msg);
}

// Vrai si le bot emetteur a pu se connecter avec l'intent Presence (filtre « membres en ligne »).
function hasPresences(client) {
  try {
    return Boolean(client?.options?.intents?.has?.(GatewayIntentBits.GuildPresences));
  } catch {
    return false;
  }
}

// token -> { client, state: 'connecting' | 'online' | 'error', name, error, token, cancel, reconnectTimer }
const extra = new Map();
// userId -> [tokens]
let byUser = new Map();
// userId -> Set(tokens desactives)
let offByUser = new Map();
// token -> { at, reason, code, name } : bots signales spam / bloques par Discord, exclus de l'envoi.
let flagged = new Map();
let loading = null;
// File d'attente des connexions (3 bots a la fois maximum, en arriere-plan).
const queue = [];
const queued = new Set();
const connecting = new Map(); // token -> entree en cours de connexion
let activeConnects = 0;
let consecutiveNetworkFailures = 0;
const changeListeners = new Set();

function ownerOfToken(token) {
  for (const [uid, list] of byUser) if (list.includes(token)) return String(uid);
  return '';
}

function notifyChange(token) {
  const uid = ownerOfToken(token);
  if (!uid) return;
  for (const fn of [...changeListeners]) {
    try { fn(token, uid); } catch {}
  }
}

// Prevenu quand un bot emetteur passe en ligne ou echoue (pour rafraichir les panels du membre).
function onChange(fn) {
  if (typeof fn !== 'function') return () => {};
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

function cleanList(list) {
  return [...new Set((Array.isArray(list) ? list : []).map(String).map(s => s.trim()).filter(s => TOKEN_RE.test(s)))];
}

function readFlagged(rawFlagged) {
  const map = new Map();
  if (!rawFlagged || typeof rawFlagged !== 'object') return map;
  for (const [token, info] of Object.entries(rawFlagged)) {
    if (!TOKEN_RE.test(token)) continue;
    const code = Number(info?.code) || 0;
    const reason = String(info?.reason || 'signalé comme spam').slice(0, 120);
    // Ancienne version : 40003/40004 (limites temporaires) etaient signales a tort comme spam.
    if (code === 40003 || code === 40004 || /ouverture de MP trop rapide|envoi temporairement désactivé/i.test(reason)) continue;
    map.set(token, {
      at: Math.round(Number(info?.at) || 0),
      reason,
      code: info?.code ?? null,
      name: String(info?.name || 'bot').slice(0, 80),
    });
  }
  return map;
}

function readState() {
  const users = new Map();
  const off = new Map();
  let flaggedMap = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw && typeof raw === 'object' && raw.users && typeof raw.users === 'object') {
      for (const [uid, list] of Object.entries(raw.users)) {
        const clean = cleanList(list);
        if (!clean.length) continue;
        users.set(String(uid), clean);
        const rawOff = raw.off && typeof raw.off === 'object' ? raw.off[uid] : null;
        if (Array.isArray(rawOff)) {
          const names = rawOff.map(String);
          const set = new Set(clean.filter(t => names.includes(t)));
          if (set.size) off.set(String(uid), set);
        }
      }
      flaggedMap = readFlagged(raw.flagged);
      return { users, off, flagged: flaggedMap };
    }
    // Ancien format { tokens: [...] } : attribue au proprietaire du bot.
    const legacy = cleanList(Array.isArray(raw) ? raw : (raw?.tokens || []));
    const owner = botconfig.get().ownerId || '';
    if (legacy.length && owner) users.set(String(owner), legacy);
    return { users, off, flagged: flaggedMap };
  } catch {
    return { users, off, flagged: flaggedMap };
  }
}

function parseTokens(raw) {
  return cleanList(String(raw || '').split(/[\s,;]+/).map(s => s.trim()).filter(s => TOKEN_RE.test(s)));
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    const users = {};
    const off = {};
    const flaggedOut = {};
    for (const [uid, tokens] of byUser) {
      if (!tokens.length) continue;
      users[uid] = tokens;
      const set = offByUser.get(uid);
      if (set && set.size) {
        const list = tokens.filter(t => set.has(t));
        if (list.length) off[uid] = list;
      }
    }
    for (const [token, info] of flagged) flaggedOut[token] = info;
    fs.writeFileSync(tmp, JSON.stringify({ users, off, flagged: flaggedOut }));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[dmall] sauvegarde des bots emetteurs impossible :', e.message);
  }
}

function isNetworkError(e) {
  const msg = String(e?.message || e || '');
  const code = [e?.code, e?.rawError?.code, e?.cause?.code].filter(Boolean).join(' ');
  return /delai de connexion|connexion interrompue|timed? ?out|timeout|ECONN|ENOTFOUND|EAI_AGAIN|UND_ERR|ETIMEDOUT|readyState|websocket|socket hang up|network error/i.test(msg)
    || /ECONN|ENOTFOUND|EAI_AGAIN|UND_ERR|ETIMEDOUT/i.test(code);
}

function loginError(e) {
  const msg = String(e?.message || '');
  if (/token/i.test(msg)) return 'token invalide';
  if (isDisallowedIntents(e)) return 'intents refusés par Discord';
  if (/delai/i.test(msg)) return 'delai de connexion depasse';
  if (isNetworkError(e)) return 'connexion impossible (réseau Discord)';
  return msg.slice(0, 120) || 'connexion impossible';
}

// Ne jamais attendre destroy() : si la WebSocket est bloquee, ca figerait la file de connexion.
function destroyClient(client) {
  try {
    const p = client?.destroy?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

function clearEntryTimers(entry) {
  if (entry?.reconnectTimer) {
    clearTimeout(entry.reconnectTimer);
    entry.reconnectTimer = null;
  }
}

// Discord injoignable : libere la file et marque les bots en attente hors ligne (re-import pour retenter).
function tripQueue() {
  consecutiveNetworkFailures = 0;
  let failed = 0;
  while (queue.length) {
    const token = queue.shift();
    queued.delete(token);
    const e = extra.get(token);
    if (!e || e.state === 'online') continue;
    e.state = 'error';
    e.error = 'connexion impossible (réseau Discord)';
    e.client = null;
    failed++;
    notifyChange(token);
  }
  if (failed) console.error(`[dmall] réseau Discord indisponible : ${failed} bot(s) émetteur(s) en attente marqué(s) hors ligne.`);
}

function tokenUsed(token) {
  for (const list of byUser.values()) if (list.includes(token)) return true;
  return false;
}

// Vrai si le token appartient deja a un autre membre (un bot emetteur = un seul membre).
function usedByOther(userId, token) {
  for (const [uid, list] of byUser) if (uid !== userId && list.includes(token)) return true;
  return false;
}

// Le bot principal (token de config.js) peut servir de bot emetteur sans ouvrir une 2e connexion :
// on adopte son client deja connecte. Il n'est utilise que s'il est enregistre dans senders.json.
let mainClient = null;

function ownToken() {
  return String(botconfig.get().token || '');
}

function adoptEntry(token) {
  if (!mainClient || !token || flagged.has(token)) return false;
  const prev = extra.get(token);
  if (prev && prev.state === 'online' && prev.client === mainClient) return false;
  extra.set(token, {
    client: mainClient,
    state: 'online',
    name: mainClient.user?.username || 'bot',
    error: '',
    token,
    cancelled: false,
    cancel: null,
    onlineOnce: true,
    presences: hasPresences(mainClient),
    reconnectTimer: null,
    adopted: true,
  });
  notifyChange(token);
  return true;
}

// Appele au demarrage (events/ready.js) avec le client principal deja connecte.
function adopt(client) {
  if (!client) return false;
  mainClient = client;
  const token = ownToken();
  if (!token) return false;
  return tokenUsed(token) ? adoptEntry(token) : false;
}

// Ajoute un bot a la file de connexion (sans attendre). Retourne true s'il vient d'etre mis en attente.
function scheduleConnect(token) {
  const t = String(token || '');
  if (!t || flagged.has(t)) return false;
  // Bot principal : client deja connecte, jamais de 2e connexion pour le meme token.
  if (t === ownToken()) return adoptEntry(t);
  const prev = extra.get(t);
  if (prev && prev.state === 'online') return false;
  const active = connecting.get(t);
  if (queued.has(t) || (active && extra.get(t) === active)) return false;
  const entry = { client: null, state: 'connecting', name: prev?.name || 'bot', error: '', token: t, cancelled: false, cancel: null, onlineOnce: false, presences: false, reconnectTimer: null };
  extra.set(t, entry);
  queued.add(t);
  queue.push(t);
  pumpQueue();
  return true;
}

function pumpQueue() {
  while (activeConnects < CONNECT_CONCURRENCY && queue.length) {
    const token = queue.shift();
    queued.delete(token);
    if (!tokenUsed(token)) {
      const e = extra.get(token);
      if (e && e.state !== 'online') extra.delete(token);
      continue;
    }
    if (flagged.has(token)) continue;
    const entry = extra.get(token);
    if (!entry || entry.state === 'online') continue;
    connecting.set(token, entry);
    activeConnects++;
    connectNow(token, entry)
      .catch(() => {})
      .finally(() => {
        if (connecting.get(token) === entry) connecting.delete(token);
        activeConnects--;
        pumpQueue();
      });
  }
}

async function connectNow(token, entry) {
  let lastError = null;
  // 1er essai avec Presence (membres en ligne), 2e sans, 3e sans aucun intent privilegie.
  for (let tier = 0; tier < INTENT_TIERS.length; tier++) {
    const intents = INTENT_TIERS[tier];
    const withPrivileged = tier < INTENT_TIERS.length - 1;
    const withPresence = tier === 0;
    let client;
    try {
      client = new Client({
        intents,
        // Caches inutiles desactives : moins de memoire quand beaucoup de bots sont connectes.
        // PresenceManager reste actif pour le filtre « membres en ligne ».
        makeCache: Options.cacheWithLimits({ MessageManager: 0, ReactionManager: 0 }),
        // Les 429 sur l'ouverture de MP et l'envoi de MP remontent a dmall.js : gestion 40003/429 maitrisee.
        rest: {
          rejectOnRateLimit: (data) => {
            const route = String(data?.route || '');
            return route === '/users/@me/channels' || route === '/channels/:id/messages';
          },
        },
      });
    } catch (e) {
      entry.state = 'error';
      entry.error = loginError(e);
      if (extra.get(token) === entry) notifyChange(token);
      return;
    }
    entry.client = client;
    entry.presences = withPresence;
    client.on?.('error', (e) => console.error('[dmall] bot emetteur :', e?.message || e));
    // Un bot deja en ligne qui perd la connexion : on lui laisse RECONNECT_TIMEOUT_MS pour revenir.
    // S'il ne revient pas, on detruit le client pour arreter la boucle interne de @discordjs/ws.
    const markOnline = () => {
      if (!entry.onlineOnce || entry.state !== 'connecting' || extra.get(token) !== entry) return;
      clearEntryTimers(entry);
      entry.state = 'online';
      entry.error = '';
      consecutiveNetworkFailures = 0;
      notifyChange(token);
    };
    client.on?.(Events.ShardResume, markOnline);
    client.on?.(Events.ShardReady, markOnline);
    client.on?.(Events.ShardReconnecting, () => {
      if (entry.state === 'connecting' && !entry.onlineOnce) {
        // Reconnexion en boucle pendant la connexion initiale : on arrete tout de suite.
        entry.cancel?.(new Error('connexion interrompue'));
        return;
      }
      if (!entry.onlineOnce || entry.state !== 'online' || entry.reconnectTimer) return;
      entry.state = 'connecting';
      notifyChange(token);
      entry.reconnectTimer = setTimeout(() => {
        entry.reconnectTimer = null;
        if (entry.state === 'online') return;
        entry.onlineOnce = false;
        entry.state = 'error';
        entry.error = 'connexion perdue (réseau Discord)';
        entry.client = null;
        entry.cancel = null;
        if (extra.get(token) === entry) notifyChange(token);
        destroyClient(client);
      }, RECONNECT_TIMEOUT_MS);
      if (entry.reconnectTimer.unref) entry.reconnectTimer.unref();
    });
    // Discord refuse un intent privilegie (4014) : on reessaie tout de suite avec le palier suivant.
    client.on?.(Events.ShardDisconnect, (ev) => {
      if (withPrivileged && !entry.onlineOnce && !entry.cancelled && ev?.code === 4014) {
        entry.cancel?.(new Error('disallowed intents'));
      }
    });
    let cancelReject;
    const cancelled = new Promise((_, reject) => { cancelReject = reject; });
    cancelled.catch(() => {});
    entry.cancel = (reason) => cancelReject(reason || new Error('connexion annulée'));
    const ready = new Promise((resolve) => {
      client.once(Events.ClientReady, () => resolve());
    });
    // Le delai couvre tout : requete REST, poignee de main WebSocket ET ClientReady.
    // Sans ca, client.login() peut rester bloque indefiniment dans les reconnexions de @discordjs/ws.
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('delai de connexion depasse')), LOGIN_TIMEOUT_MS);
      if (timer.unref) timer.unref();
    });
    timeout.catch(() => {});
    const loginTask = (async () => {
      await client.login(token);
      if (!client.isReady?.()) await ready;
    })();
    loginTask.catch(() => {});
    try {
      await Promise.race([loginTask, cancelled, timeout]);
      if (timer) clearTimeout(timer);
      if (entry.cancelled || !tokenUsed(token) || flagged.has(token) || extra.get(token) !== entry) throw new Error('connexion annulée');
      entry.name = client.user?.username || 'bot';
      entry.state = 'online';
      entry.error = '';
      entry.cancel = null;
      entry.onlineOnce = true;
      entry.presences = withPresence;
      consecutiveNetworkFailures = 0;
      notifyChange(token);
      return;
    } catch (e) {
      if (timer) clearTimeout(timer);
      clearEntryTimers(entry);
      entry.onlineOnce = false;
      entry.cancel = null;
      entry.client = null;
      destroyClient(client);
      lastError = e;
      // Intent refuse (Presence ou Server Members non actives sur le portail) : palier suivant.
      if (withPrivileged && !entry.cancelled && isDisallowedIntents(e)) {
        entry.error = '';
        continue;
      }
      break;
    }
  }
  entry.onlineOnce = false;
  entry.cancel = null;
  entry.client = null;
  entry.presences = false;
  const flag = flagged.get(token);
  entry.state = flag ? 'flagged' : 'error';
  entry.error = flag ? flag.reason : (entry.cancelled ? 'connexion annulée' : loginError(lastError));
  if (!entry.cancelled && !flag && extra.get(token) === entry && tokenUsed(token)) {
    if (isNetworkError(lastError)) {
      consecutiveNetworkFailures++;
      if (consecutiveNetworkFailures >= NETWORK_FAILURE_LIMIT) tripQueue();
    } else {
      consecutiveNetworkFailures = 0;
    }
    notifyChange(token);
  }
}

function drop(token) {
  if (tokenUsed(token)) return;
  const qi = queue.indexOf(token);
  if (qi !== -1) {
    queue.splice(qi, 1);
    queued.delete(token);
    const qe = extra.get(token);
    if (qe && qe.state !== 'online') extra.delete(token);
    return;
  }
  const e = extra.get(token);
  if (!e) return;
  e.cancelled = true;
  clearEntryTimers(e);
  if (extra.get(token) === e) extra.delete(token);
  try { e.cancel?.(new Error('connexion annulée')); } catch {}
  if (!e.adopted) destroyClient(e.client);
}

// Charge les tokens enregistres (tous les membres) une seule fois par processus.
// Les connexions se font en arriere-plan, 3 bots a la fois : Multibot reste disponible tout de suite.
function ensureLoaded() {
  if (!loading) {
    const state = readState();
    byUser = state.users;
    offByUser = state.off;
    flagged = state.flagged;
    const all = new Set();
    for (const list of byUser.values()) list.forEach(t => all.add(t));
    for (const token of all) if (!flagged.has(token)) scheduleConnect(token);
    loading = Promise.resolve();
  }
  return loading;
}

function isActive(userId, token) {
  if (flagged.has(String(token || ''))) return false;
  const set = offByUser.get(String(userId));
  return !set || !set.has(token);
}

function activeTokens(userId) {
  const uid = String(userId);
  return (byUser.get(uid) || []).filter(t => isActive(uid, t));
}

// Remplace les tokens d'un membre (enregistre + connecte / deconnecte ses bots).
// Un token deja enregistre par un autre membre est refuse : chaque membre a ses propres bots.
// Les bots deja desactives restent desactives ; un nouveau bot est actif par defaut.
async function setTokens(userId, raw) {
  await ensureLoaded();
  const uid = String(userId);
  const prevTokens = byUser.get(uid) || [];
  const parsed = parseTokens(raw);
  const rejected = parsed.filter(t => usedByOther(uid, t));
  const next = parsed.filter(t => !rejected.includes(t));
  if (next.length) byUser.set(uid, next);
  else byUser.delete(uid);
  const prevOff = offByUser.get(uid);
  if (prevOff) {
    const kept = new Set(next.filter(t => prevOff.has(t)));
    if (kept.size) offByUser.set(uid, kept);
    else offByUser.delete(uid);
  }
  save();
  for (const token of prevTokens) if (!next.includes(token)) drop(token);
  let connectingCount = 0;
  for (const token of next) if (scheduleConnect(token)) connectingCount++;
  // Retour immediat : les bots se connectent en arriere-plan (3 a la fois maximum).
  return { tokens: next, rejected, connecting: connectingCount };
}

// Active ou desactive des bots du membre (tokens choisis dans le menu des bots actifs).
async function setActiveTokens(userId, selected) {
  await ensureLoaded();
  const uid = String(userId);
  const tokens = byUser.get(uid) || [];
  const chosen = new Set((Array.isArray(selected) ? selected : []).map(String));
  const off = tokens.filter(t => !chosen.has(t));
  if (off.length) offByUser.set(uid, new Set(off));
  else offByUser.delete(uid);
  save();
  return activeTokens(uid);
}

function rawTokens(userId) {
  return [...(byUser.get(String(userId)) || [])];
}

function entryInfo(entry) {
  return entry
    ? { client: entry.client, state: entry.state, name: entry.name, error: entry.error, presences: !!entry.presences }
    : { client: null, state: 'connecting', name: 'bot', error: '', presences: false };
}

function isFlagged(token) {
  return flagged.has(String(token || ''));
}

function flagInfo(token) {
  return flagged.get(String(token || '')) || null;
}

// Bots signales spam d'un membre (sans exposer les tokens), avec leur index dans rawTokens.
function flaggedList(userId) {
  const out = [];
  rawTokens(userId).forEach((token, index) => {
    const info = flagged.get(token);
    if (info) out.push({ index, name: info.name || 'bot', reason: info.reason || 'signalé comme spam', at: info.at || 0 });
  });
  return out;
}

// Retire le bot de la file et ferme sa connexion (client detruit, reconnexion annulee).
function stopEntry(token) {
  const qi = queue.indexOf(token);
  if (qi !== -1) {
    queue.splice(qi, 1);
    queued.delete(token);
  }
  const entry = extra.get(token);
  if (!entry) return;
  entry.cancelled = true;
  clearEntryTimers(entry);
  try { entry.cancel?.(new Error('bot signalé spam')); } catch {}
  // Le client du bot principal n'est jamais detruit par senders : il fait tourner le bot.
  if (entry.adopted) return;
  destroyClient(entry.client);
}

// Marque un bot comme signale spam / bloque : il ne se reconnecte plus et n'envoie plus.
// Le token reste enregistre ; seul l'utilisateur peut le reactiver depuis le panneau.
function flag(token, reason = 'signalé comme spam', code = null, name = '') {
  const t = String(token || '');
  if (!TOKEN_RE.test(t)) return null;
  const existing = flagged.get(t);
  const entry = extra.get(t);
  const info = existing || {
    at: Date.now(),
    reason: String(reason || 'signalé comme spam').slice(0, 120),
    code: code ?? null,
    name: String(name || entry?.client?.user?.username || entry?.name || 'bot').slice(0, 80),
  };
  if (!existing) flagged.set(t, info);
  stopEntry(t);
  extra.set(t, {
    client: null, state: 'flagged', name: info.name, error: info.reason, token: t,
    cancelled: true, cancel: null, onlineOnce: false, presences: false, reconnectTimer: null,
  });
  save();
  if (!existing) {
    console.error(`[dmall] bot émetteur signalé spam (${info.reason}) : désactivé pour l'envoi.`);
    notifyChange(t);
  }
  return info;
}

// Reactive un bot signale (apres verification du token) : il se reconnecte et peut renvoyer.
function unflag(token) {
  const t = String(token || '');
  if (!flagged.delete(t)) return false;
  const entry = extra.get(t);
  if (entry && entry.state === 'flagged') extra.delete(t);
  save();
  if (tokenUsed(t)) scheduleConnect(t);
  notifyChange(t);
  return true;
}

// Tous les bots emetteurs d'un membre, avec active = true/false et flagged = signale spam.
function list(userId) {
  const uid = String(userId);
  return rawTokens(uid).map(t => {
    const info = flagged.get(t);
    if (info) {
      const entry = extra.get(t);
      return {
        client: null,
        state: 'flagged',
        name: info.name || entry?.name || 'bot',
        error: info.reason || 'signalé comme spam',
        presences: false,
        active: false,
        flagged: true,
        flagReason: info.reason || 'signalé comme spam',
        flagAt: info.at || 0,
      };
    }
    return { ...entryInfo(extra.get(t)), active: isActive(uid, t), flagged: false, flagReason: '' };
  });
}

// Bots emetteurs actifs et en ligne d'un membre.
function onlineSenders(userId) {
  const uid = String(userId);
  return rawTokens(uid)
    .filter(t => isActive(uid, t))
    .map(t => entryInfo(extra.get(t)))
    .filter(s => s.state === 'online' && s.client)
    .map(s => ({ client: s.client, name: s.name }));
}

function count(g) {
  return Number.isFinite(g?.memberCount) ? g.memberCount : (g?.members?.cache?.size || 0);
}

// Tous les serveurs des bots emetteurs actifs d'un membre, regroupes par serveur.
function guildEntries(userId) {
  const map = new Map();
  for (const s of onlineSenders(userId)) {
    const cache = s.client.guilds?.cache;
    if (!cache) continue;
    for (const g of cache.values()) {
      let entry = map.get(g.id);
      if (!entry) {
        entry = { id: g.id, name: g.name || 'Serveur', icon: g.iconURL?.({ size: 128 }) || '', banner: g.bannerURL?.({ size: 1024 }) || '', memberCount: 0, ownerId: g.ownerId || '', senders: [] };
        map.set(g.id, entry);
      }
      entry.memberCount = Math.max(entry.memberCount, count(g));
      if (!entry.ownerId && g.ownerId) entry.ownerId = g.ownerId;
      // Un client Discord n'apparait qu'une fois par serveur dans son cache : pas besoin de recherche lineaire.
      entry.senders.push(s);
    }
  }
  return [...map.values()];
}

function guildEntry(userId, id) {
  return guildEntries(userId).find(e => e.id === id) || null;
}

module.exports = {
  FILE,
  CONNECT_CONCURRENCY,
  LOGIN_TIMEOUT_MS,
  RECONNECT_TIMEOUT_MS,
  NETWORK_FAILURE_LIMIT,
  ensureLoaded,
  adopt,
  ownToken,
  setTokens,
  ownerOfToken,
  onChange,
  setActiveTokens,
  isActive,
  activeTokens,
  rawTokens,
  isFlagged,
  flagInfo,
  flaggedList,
  flag,
  unflag,
  readState,
  list,
  onlineSenders,
  guildEntries,
  guildEntry,
  parseTokens,
  TOKEN_RE,
  hasPresences,
};
