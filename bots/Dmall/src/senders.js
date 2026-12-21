const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Events } = require('discord.js');
const botconfig = require('./botconfig');

// Tokens des bots emetteurs, propres a chaque membre (cle = id Discord du membre).
// Chaque membre ajoute ses propres tokens depuis son panel ; seuls ses bots envoient les MP.
// Le bot Dmall lui-meme n'envoie aucun MP : il affiche seulement le panel.
// offByUser : tokens que le membre a decoches dans le menu (bots desactives pour l'envoi).
const FILE = path.join(botconfig.dataDir(), 'senders.json');
const LOGIN_TIMEOUT_MS = 20000;
const TOKEN_RE = /^[A-Za-z0-9_.-]{30,}$/;

// token -> { client, state: 'connecting' | 'online' | 'error', name, error, token, ready }
const extra = new Map();
// userId -> [tokens]
let byUser = new Map();
// userId -> Set(tokens desactives)
let offByUser = new Map();
let loading = null;

function cleanList(list) {
  const own = botconfig.get().token || '';
  return [...new Set((Array.isArray(list) ? list : []).map(String).map(s => s.trim()).filter(s => TOKEN_RE.test(s) && s !== own))];
}

function readState() {
  const users = new Map();
  const off = new Map();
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
      return { users, off };
    }
    // Ancien format { tokens: [...] } : attribue au proprietaire du bot.
    const legacy = cleanList(Array.isArray(raw) ? raw : (raw?.tokens || []));
    const owner = botconfig.get().ownerId || '';
    if (legacy.length && owner) users.set(String(owner), legacy);
    return { users, off };
  } catch {
    return { users, off };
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
    for (const [uid, tokens] of byUser) {
      if (!tokens.length) continue;
      users[uid] = tokens;
      const set = offByUser.get(uid);
      if (set && set.size) {
        const list = tokens.filter(t => set.has(t));
        if (list.length) off[uid] = list;
      }
    }
    fs.writeFileSync(tmp, JSON.stringify({ users, off }));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[dmall] sauvegarde des bots emetteurs impossible :', e.message);
  }
}

function loginError(e) {
  const msg = String(e?.message || '');
  if (/token/i.test(msg)) return 'token invalide';
  if (/delai/i.test(msg)) return 'delai de connexion depasse';
  return msg.slice(0, 120) || 'connexion impossible';
}

function connect(token) {
  const prev = extra.get(token);
  if (prev && (prev.state === 'online' || prev.state === 'connecting')) return prev.ready || Promise.resolve();
  const entry = { client: null, state: 'connecting', name: 'bot', error: '', token, ready: null };
  extra.set(token, entry);
  entry.ready = (async () => {
    let client;
    try {
      client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
    } catch (e) {
      entry.state = 'error';
      entry.error = loginError(e);
      return;
    }
    entry.client = client;
    client.on?.('error', (e) => console.error('[dmall] bot emetteur :', e?.message || e));
    let timer;
    const ready = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('delai de connexion depasse')), LOGIN_TIMEOUT_MS);
      if (timer.unref) timer.unref();
      client.once(Events.ClientReady, () => resolve());
    });
    ready.catch(() => {});
    try {
      await client.login(token);
      await ready;
      clearTimeout(timer);
      entry.name = client.user?.username || 'bot';
      entry.state = 'online';
      entry.error = '';
    } catch (e) {
      clearTimeout(timer);
      entry.state = 'error';
      entry.error = loginError(e);
      entry.client = null;
      try { client.destroy(); } catch {}
    }
  })();
  return entry.ready;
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

function drop(token) {
  if (tokenUsed(token)) return;
  const e = extra.get(token);
  if (!e) return;
  extra.delete(token);
  try { e.client?.destroy(); } catch {}
}

// Charge les tokens enregistres (tous les membres) une seule fois par processus.
function ensureLoaded() {
  if (!loading) {
    const state = readState();
    byUser = state.users;
    offByUser = state.off;
    const all = new Set();
    for (const list of byUser.values()) list.forEach(t => all.add(t));
    loading = Promise.all([...all].map(t => connect(t)));
  }
  return loading;
}

function isActive(userId, token) {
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
  await Promise.all(next.map(t => connect(t)));
  return { tokens: next, rejected };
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
    ? { client: entry.client, state: entry.state, name: entry.name, error: entry.error }
    : { client: null, state: 'connecting', name: 'bot', error: '' };
}

// Tous les bots emetteurs d'un membre, avec active = true/false selon le menu.
function list(userId) {
  const uid = String(userId);
  return rawTokens(uid).map(t => ({ ...entryInfo(extra.get(t)), active: isActive(uid, t) }));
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
      if (!entry.senders.some(x => x.client === s.client)) entry.senders.push(s);
    }
  }
  return [...map.values()];
}

function guildEntry(userId, id) {
  return guildEntries(userId).find(e => e.id === id) || null;
}

module.exports = {
  FILE,
  ensureLoaded,
  setTokens,
  setActiveTokens,
  isActive,
  activeTokens,
  rawTokens,
  list,
  onlineSenders,
  guildEntries,
  guildEntry,
  parseTokens,
  TOKEN_RE,
};
