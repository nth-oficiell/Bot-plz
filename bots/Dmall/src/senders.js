const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Events } = require('discord.js');
const botconfig = require('./botconfig');

// Tokens des bots emetteurs, ajoutes depuis le panel par le proprietaire du bot.
// Seuls ces bots envoient les MP : le bot Dmall sert seulement a afficher le panel.
const FILE = path.join(botconfig.dataDir(), 'senders.json');
const LOGIN_TIMEOUT_MS = 20000;
const TOKEN_RE = /^[A-Za-z0-9_.-]{30,}$/;

// token -> { client, state: 'connecting' | 'online' | 'error', name, error, ready }
const extra = new Map();
let saved = [];
let loading = null;

function readFileTokens() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const list = Array.isArray(raw) ? raw : (raw?.tokens || []);
    return list.map(String).map(s => s.trim()).filter(s => TOKEN_RE.test(s));
  } catch {
    return [];
  }
}

function parseTokens(raw) {
  const own = botconfig.get().token || '';
  const list = String(raw || '').split(/[\s,;]+/).map(s => s.trim()).filter(s => TOKEN_RE.test(s));
  return [...new Set(list)].filter(t => t !== own);
}

function saveTokens(tokens) {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ tokens }));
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

function drop(token) {
  const e = extra.get(token);
  if (!e) return;
  extra.delete(token);
  try { e.client?.destroy(); } catch {}
}

// Charge les tokens enregistres une seule fois par processus.
function ensureLoaded() {
  if (!loading) {
    const own = botconfig.get().token || '';
    saved = readFileTokens().filter(t => t !== own);
    loading = Promise.all(saved.map(t => connect(t)));
  }
  return loading;
}

// Remplace la liste des bots emetteurs (enregistre + connecte / deconnecte).
async function setTokens(raw) {
  await ensureLoaded();
  const next = parseTokens(raw);
  for (const token of [...extra.keys()]) if (!next.includes(token)) drop(token);
  saved = next;
  saveTokens(next);
  await Promise.all(next.map(t => connect(t)));
  return next;
}

function rawTokens() {
  return [...saved];
}

function list() {
  return [...extra.values()].map(e => ({ client: e.client, state: e.state, name: e.name, error: e.error }));
}

function onlineSenders() {
  return list()
    .filter(s => s.state === 'online' && s.client)
    .map(s => ({ client: s.client, name: s.name }));
}

function count(g) {
  return Number.isFinite(g?.memberCount) ? g.memberCount : (g?.members?.cache?.size || 0);
}

// Tous les serveurs de tous les bots emetteurs en ligne, regroupes par serveur.
function guildEntries() {
  const map = new Map();
  for (const s of onlineSenders()) {
    const cache = s.client.guilds?.cache;
    if (!cache) continue;
    for (const g of cache.values()) {
      let entry = map.get(g.id);
      if (!entry) {
        entry = { id: g.id, name: g.name || 'Serveur', memberCount: 0, ownerId: g.ownerId || '', senders: [] };
        map.set(g.id, entry);
      }
      entry.memberCount = Math.max(entry.memberCount, count(g));
      if (!entry.ownerId && g.ownerId) entry.ownerId = g.ownerId;
      if (!entry.senders.some(x => x.client === s.client)) entry.senders.push(s);
    }
  }
  return [...map.values()];
}

function guildEntry(id) {
  return guildEntries().find(e => e.id === id) || null;
}

module.exports = {
  FILE,
  ensureLoaded,
  setTokens,
  rawTokens,
  list,
  onlineSenders,
  guildEntries,
  guildEntry,
  parseTokens,
  TOKEN_RE,
};
