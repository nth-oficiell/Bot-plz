// Panneau web Glow Bots : site de gestion des bots, servi directement par le manager.
// Connexion avec Discord (OAuth2, application du bot manager) : les owners voient et gèrent
// tous les bots, chaque client voit et gère ses propres bots.
// Le serveur écoute sur 0.0.0.0 (l'IP de l'hébergeur) et le port configuré (webPanel.port,
// sinon SERVER_PORT / PORT fournis par l'hébergeur, sinon 3000).
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { data, save } = require('./db');
const runner = require('./runner');
const errorlog = require('./errorlog');
const blacklist = require('./blacklist');

const ROOT = path.join(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'web');
const DATA_DIR = path.join(ROOT, 'data');
const CONFIG_FILE = path.join(ROOT, 'config.js');
const SECRET_FILE = path.join(DATA_DIR, 'web.json');
const SYNC_FILE = path.join(ROOT, '.github-sync.json');
const API = 'https://discord.com/api/v10';
const RELAY_URL = 'https://nth-oficiell.github.io/Bot-plz/oauth.html';
const SESSION_DAYS = 7;
const STATE_TTL_MS = 10 * 60 * 1000;
const USER_TTL_MS = 5 * 60 * 1000;
const DEFAULT_PORT = 3000;
const PORT_FALLBACKS = 20;

const STATIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/styles.css', 'styles.css'],
  ['/app.js', 'app.js'],
  ['/favicon.svg', 'favicon.svg'],
]);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const STATUS_TYPES = ['Playing', 'Watching', 'Listening', 'Competing', 'Streaming', 'Custom'];
const PRESENCES = ['online', 'idle', 'dnd', 'invisible'];
const STATE_ORDER = { online: 0, starting: 1, offline: 2, stopped: 3, no_token: 4, suspended: 5, expired: 6 };

let server = null;
let serverInfo = null;
let clientRef = null;
let configMtime = -1;
let configCache = null;
let cachedSecret = '';
const states = new Map();
const knownUsers = new Map();

// ------------------------------- utilitaires -------------------------------

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function toPort(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 && n <= 65535 ? n : 0;
}

function trimUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function rand(bytes = 18) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// ------------------------------- configuration -------------------------------

function loadConfig() {
  try {
    const m = fs.statSync(CONFIG_FILE).mtimeMs;
    if (!configCache || m !== configMtime) {
      delete require.cache[require.resolve(CONFIG_FILE)];
      configCache = require(CONFIG_FILE);
      configMtime = m;
    }
  } catch {
    if (!configCache) configCache = {};
  }
  return configCache;
}

function settings() {
  const c = loadConfig();
  const w = c.webPanel && typeof c.webPanel === 'object' ? c.webPanel : {};
  const env = process.env;
  const rawEnabled = w.enabled !== undefined ? w.enabled : env.WEB_PANEL_ENABLED;
  const enabled = !(rawEnabled === false || /^(0|false|off|no|non)$/i.test(String(rawEnabled ?? '')));
  const envPort = toPort(env.SERVER_PORT) || toPort(env.PORT) || 0;
  return {
    enabled,
    brand: c.brand || 'Glow Bots',
    port: toPort(w.port) || 0,
    envPort,
    publicUrl: trimUrl(w.publicUrl || env.WEB_PUBLIC_URL || ''),
    clientId: String(w.clientId || env.DISCORD_CLIENT_ID || '').trim(),
    clientSecret: String(w.clientSecret || env.WEB_CLIENT_SECRET || env.DISCORD_CLIENT_SECRET || env.OAUTH_CLIENT_SECRET || '').trim(),
    redirectUri: String(w.redirectUri || env.WEB_REDIRECT_URI || '').trim(),
    relayUrl: String(w.relayUrl || env.WEB_RELAY_URL || RELAY_URL).trim(),
    token: c.token || '',
  };
}

function appIdOf(s) {
  return String(clientRef?.application?.id || clientRef?.user?.id || s.clientId || '').trim();
}

function configInfo(s) {
  const appId = appIdOf(s);
  const missing = [];
  if (!appId) missing.push('application');
  if (!s.clientSecret) missing.push('clientSecret');
  const mode = s.redirectUri ? 'direct' : 'relay';
  return {
    ok: missing.length === 0,
    missing,
    appId: appId || null,
    mode,
    redirectUri: mode === 'relay' ? s.relayUrl : s.redirectUri,
    callbackPath: '/auth/callback',
  };
}

// ------------------------------- sessions / cookies -------------------------------

function webSecret() {
  if (cachedSecret) return cachedSecret;
  try {
    const raw = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8'));
    if (typeof raw.secret === 'string' && raw.secret.length >= 32) {
      cachedSecret = raw.secret;
      return cachedSecret;
    }
  } catch {}
  const secret = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SECRET_FILE, JSON.stringify({ secret }, null, 2));
  } catch (e) {
    console.error('[web] écriture de data/web.json impossible :', e.message);
  }
  cachedSecret = secret;
  return secret;
}

function sign(payload) {
  return crypto.createHmac('sha256', webSecret()).update(payload).digest('base64url');
}

function signSession(uid) {
  const payload = Buffer.from(JSON.stringify({ uid: String(uid), exp: Date.now() + SESSION_DAYS * 86400000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function verifySession(value) {
  const raw = String(value || '');
  const i = raw.lastIndexOf('.');
  if (i <= 0) return null;
  const payload = raw.slice(0, i);
  const sig = raw.slice(i + 1);
  if (!safeEqual(sig, sign(payload))) return null;
  try {
    const obj = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!obj || typeof obj.uid !== 'string' || !obj.uid) return null;
    if (!(Number(obj.exp) > Date.now())) return null;
    return obj.uid;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

function cookieHeader(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}`;
}

function setCookie(res, name, value, maxAge) {
  const prev = res.getHeader('Set-Cookie');
  const list = Array.isArray(prev) ? prev : prev ? [String(prev)] : [];
  list.push(cookieHeader(name, value, maxAge));
  res.setHeader('Set-Cookie', list);
}

function clearCookie(res, name) {
  setCookie(res, name, '', 0);
}

function currentUid(req) {
  return verifySession(parseCookies(req).gp_session);
}

// ------------------------------- réponses HTTP -------------------------------

function json(res, status, obj) {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function html(res, status, body) {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function pageShell(brand, title, body) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex"><title>${esc(title)} · ${esc(brand)}</title>` +
    `<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(1200px 600px at 20% 0%,#1d2450,#0a0c14 60%);color:#eef1f8;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px}` +
    `main{max-width:620px;width:100%;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.09);border-radius:20px;padding:34px 30px;box-shadow:0 24px 60px rgba(0,0,0,.45)}` +
    `h1{margin:0 0 12px;font-size:24px}p{color:#c3c9da;line-height:1.6;margin:10px 0}code{background:rgba(255,255,255,.08);padding:2px 6px;border-radius:6px;font-size:.92em}` +
    `a.btn{display:inline-block;margin-top:18px;padding:12px 20px;border-radius:12px;background:linear-gradient(135deg,#5865f2,#8b5cf6);color:#fff;text-decoration:none;font-weight:700}` +
    `ol{padding-left:20px;color:#c3c9da;line-height:1.8}</style></head><body><main>${body}</main></body></html>`;
}

function errorPage(res, status, brand, title, message) {
  return html(res, status, pageShell(brand, title,
    `<h1>${esc(title)}</h1><p>${esc(message)}</p><a class="btn" href="/">Retour au panneau</a>`));
}

function setupPage(res, brand, info) {
  const relay = RELAY_URL;
  return html(res, 503, pageShell(brand, 'Connexion Discord non configurée',
    `<h1>Connexion Discord non configurée</h1>` +
    `<p>Pour se connecter avec Discord, le panneau a besoin du <strong>Client Secret</strong> OAuth2 de l'application du bot manager.</p>` +
    `<ol>` +
    `<li>Ouvre le <a href="https://discord.com/developers/applications" target="_blank" rel="noopener" style="color:#8ea1ff">Developer Portal</a> → ton application (le bot manager) → <strong>OAuth2</strong>.</li>` +
    `<li>Dans <strong>Redirects</strong>, ajoute : <code>${esc(relay)}</code></li>` +
    `<li>Copie le <strong>Client Secret</strong> (bouton « Reset Secret »).</li>` +
    `<li>Sur l'hébergeur, ajoute la variable <code>WEB_CLIENT_SECRET</code> avec ce secret (ou <code>clientSecret</code> dans <code>webPanel</code> de <code>config.js</code>).</li>` +
    `<li>Redémarre le manager puis recharge cette page.</li>` +
    `</ol><a class="btn" href="/">Retour</a>`));
}

function serveStatic(res, pathname) {
  const name = STATIC_FILES.get(pathname);
  if (!name) return json(res, 404, { error: 'Introuvable.' });
  try {
    const buf = fs.readFileSync(path.join(WEB_DIR, name));
    const type = MIME[path.extname(name)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(buf);
  } catch {
    json(res, 404, { error: 'Fichier introuvable.' });
  }
}

// ------------------------------- OAuth2 Discord -------------------------------

function encodeState(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function decodeState(state) {
  try {
    const obj = JSON.parse(Buffer.from(String(state || ''), 'base64url').toString('utf8'));
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

function requestOrigin(req, s) {
  if (s.publicUrl && /^https?:\/\//i.test(s.publicUrl)) return s.publicUrl;
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = protoHeader === 'https' ? 'https' : 'http';
  const host = String(req.headers.host || '').trim();
  if (!host || host.length > 255 || !/^[a-z0-9.\-:\[\]]+$/i.test(host)) return '';
  return `${proto}://${host}`;
}

function explainOAuth(jsonBody) {
  const err = String(jsonBody?.error || '');
  if (err === 'invalid_client') return "Client Secret invalide pour l'application du bot manager.";
  if (err === 'invalid_grant') return 'Code expiré ou déjà utilisé : relance la connexion.';
  if (err === 'redirect_uri_mismatch') return "URL de redirection non autorisée dans le Developer Portal (OAuth2 → Redirects).";
  return [jsonBody?.error, jsonBody?.error_description].filter(Boolean).join(' : ') || 'Connexion refusée par Discord.';
}

function handleLogin(req, res) {
  const s = settings();
  const info = configInfo(s);
  if (!info.ok) return setupPage(res, s.brand, info);
  const origin = requestOrigin(req, s);
  if (!origin) return errorPage(res, 400, s.brand, 'Adresse invalide', "Impossible de déterminer l'adresse du panneau. Ouvre-le avec l'IP ou le domaine de l'hébergeur.");
  const callback = `${origin}/auth/callback`;
  const mode = info.mode;
  if (mode === 'relay' && !/^https:\/\//i.test(s.relayUrl)) {
    return errorPage(res, 503, s.brand, 'Relais invalide', "L'URL du relais OAuth2 doit être en https://.");
  }
  if (mode === 'direct' && !/^https:\/\//i.test(s.redirectUri) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(s.redirectUri)) {
    return errorPage(res, 503, s.brand, 'URL de redirection invalide', 'Discord exige une URL https:// (ou http://localhost) pour redirectUri.');
  }
  const now = Date.now();
  for (const [k, v] of states) if (v.exp <= now) states.delete(k);
  const token = rand(18);
  states.set(token, { exp: now + STATE_TTL_MS, callback, redirectUri: info.redirectUri, mode });
  const stateParam = mode === 'relay' ? encodeState({ u: callback, n: token }) : token;
  const params = new URLSearchParams({
    client_id: info.appId,
    response_type: 'code',
    redirect_uri: info.redirectUri,
    scope: 'identify',
    state: stateParam,
  });
  setCookie(res, 'gp_oauth', token, STATE_TTL_MS / 1000);
  redirect(res, `https://discord.com/oauth2/authorize?${params}`);
}

async function handleCallback(req, res, url) {
  const s = settings();
  const brand = s.brand;
  if (url.searchParams.get('error')) {
    return errorPage(res, 400, brand, 'Autorisation refusée', "La connexion Discord a été annulée. Tu peux réessayer depuis la page de connexion.");
  }
  const rawState = url.searchParams.get('state') || '';
  let token = rawState;
  let entry = states.get(token);
  const decoded = decodeState(rawState);
  if (decoded && typeof decoded.n === 'string') {
    token = decoded.n;
    entry = states.get(token);
  }
  if (!entry || entry.exp <= Date.now()) {
    return errorPage(res, 400, brand, 'Connexion expirée', 'Relance la connexion depuis la page de connexion du panneau.');
  }
  const cookieToken = parseCookies(req).gp_oauth || '';
  if (!safeEqual(cookieToken, token)) {
    return errorPage(res, 400, brand, 'Session expirée', 'Relance la connexion depuis la page de connexion du panneau.');
  }
  states.delete(token);
  const code = url.searchParams.get('code') || '';
  if (!code) return errorPage(res, 400, brand, 'Code manquant', 'Relance la connexion.');
  const info = configInfo(s);
  if (!info.ok) return setupPage(res, brand, info);

  let tokRes;
  let tokJson = {};
  try {
    tokRes = await fetch(`${API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: info.appId,
        client_secret: s.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: entry.redirectUri,
      }),
    });
    tokJson = await tokRes.json().catch(() => ({}));
  } catch (e) {
    return errorPage(res, 502, brand, 'Discord indisponible', `Impossible de contacter Discord : ${e.message}`);
  }
  if (!tokRes.ok || !tokJson.access_token) {
    console.warn('[web] échange OAuth2 refusé :', tokJson.error || tokRes.status);
    return errorPage(res, 400, brand, 'Connexion refusée', explainOAuth(tokJson));
  }
  let me = {};
  try {
    const meRes = await fetch(`${API}/users/@me`, { headers: { Authorization: `Bearer ${tokJson.access_token}` } });
    me = await meRes.json().catch(() => ({}));
  } catch {}
  if (!me.id) return errorPage(res, 400, brand, 'Profil illisible', 'Impossible de lire le profil Discord.');
  knownUsers.set(String(me.id), { at: Date.now(), user: toPublicUser(me) });
  clearCookie(res, 'gp_oauth');
  setCookie(res, 'gp_session', signSession(me.id), SESSION_DAYS * 86400);
  redirect(res, '/');
}

// ------------------------------- utilisateurs / bots -------------------------------

function avatarUrl(u) {
  try {
    if (typeof u?.displayAvatarURL === 'function') return u.displayAvatarURL({ extension: 'png', size: 128 });
    if (u?.avatar) {
      const ext = String(u.avatar).startsWith('a_') ? 'gif' : 'png';
      return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${ext}?size=128`;
    }
  } catch {}
  return 'https://cdn.discordapp.com/embed/avatars/0.png';
}

function toPublicUser(u) {
  const id = String(u?.id ?? '');
  return {
    id,
    username: u?.username || u?.globalName || u?.global_name || 'Utilisateur',
    globalName: u?.globalName || u?.global_name || u?.username || '',
    avatar: avatarUrl(u),
  };
}

async function publicUser(uid) {
  const id = String(uid ?? '');
  if (!id) return null;
  const cached = knownUsers.get(id);
  if (cached && Date.now() - cached.at < USER_TTL_MS) return cached.user;
  let raw = null;
  try {
    raw = clientRef?.users?.cache?.get?.(id) || await clientRef?.users?.fetch?.(id);
  } catch {}
  const pub = toPublicUser(raw || cached?.user || { id });
  knownUsers.set(id, { at: Date.now(), user: pub });
  return pub;
}

function knownUser(uid) {
  const id = String(uid ?? '');
  const cached = knownUsers.get(id);
  if (cached && Date.now() - cached.at < USER_TTL_MS) return cached.user;
  try {
    const u = clientRef?.users?.cache?.get?.(id);
    if (u) return toPublicUser(u);
  } catch {}
  return null;
}

function isOwnerId(uid) {
  const owners = loadConfig().ownerIds || [];
  return Array.isArray(owners) && owners.map(String).includes(String(uid));
}

function visibleSubs(uid, isOwner) {
  const subs = Array.isArray(data.subs) ? data.subs : [];
  return isOwner ? subs.slice() : subs.filter(s => String(s.ownerId) === String(uid));
}

function findBot(id) {
  return (Array.isArray(data.subs) ? data.subs : []).find(s => String(s.id) === String(id)) || null;
}

function botView(s, opts = {}) {
  const c = runner.get(s.id);
  const now = Date.now();
  const running = Boolean(c) || Boolean(runner.isRunning?.(s.id));
  const online = Boolean(c && c.user);
  const remainingMs = s.expiresAt ? Number(s.expiresAt) - now : null;
  const expired = Boolean(s.expired) || (remainingMs !== null && Number.isFinite(remainingMs) && remainingMs <= 0);
  let state = 'stopped';
  if (s.suspended) state = 'suspended';
  else if (expired) state = 'expired';
  else if (!s.token) state = 'no_token';
  else if (online) state = 'online';
  else if (running) state = 'starting';
  else if (!s.disabled) state = 'offline';
  else state = 'stopped';
  const view = {
    id: s.id,
    product: s.product,
    name: s.name || null,
    appId: s.appId || null,
    ownerId: s.ownerId != null ? String(s.ownerId) : null,
    state,
    running,
    online,
    hasToken: Boolean(s.token),
    disabled: Boolean(s.disabled),
    suspended: Boolean(s.suspended),
    suspendedReason: s.suspendedReason || '',
    expired,
    expiresAt: s.expiresAt || null,
    remainingMs: Number.isFinite(remainingMs) ? remainingMs : null,
    status: s.status || null,
    tag: online ? c.user.tag || c.user.username || null : null,
    ping: online && Number.isFinite(c.ws?.ping) ? c.ws.ping : null,
    guilds: online ? c.guilds?.cache?.size ?? 0 : 0,
    uptime: online && Number.isFinite(c.uptime) ? c.uptime : null,
  };
  if (opts.recoveryCode) view.code = s.code || null;
  if (opts.owner) view.owner = knownUser(s.ownerId) || { id: String(s.ownerId ?? ''), username: null, globalName: '', avatar: 'https://cdn.discordapp.com/embed/avatars/0.png' };
  return view;
}

function sortViews(list) {
  return list.sort((a, b) => (STATE_ORDER[a.state] ?? 9) - (STATE_ORDER[b.state] ?? 9) || Number(a.id) - Number(b.id));
}

function readSync() {
  try {
    const st = JSON.parse(fs.readFileSync(SYNC_FILE, 'utf8'));
    return { sha: String(st.commitSha || '').slice(0, 7) || null, branch: st.branch || null };
  } catch {
    return { sha: null, branch: null };
  }
}

// ------------------------------- actions sur les bots -------------------------------

async function actStart(s) {
  if (s.suspended) return { ok: false, error: `Bot suspendu par l'équipe.${s.suspendedReason ? ` (${s.suspendedReason})` : ''}` };
  if (s.expired || (s.expiresAt && Number(s.expiresAt) <= Date.now())) return { ok: false, error: 'Abonnement expiré.' };
  if (!s.token) return { ok: false, error: 'Aucun token enregistré. Utilise « Changer le token ».' };
  if (s.disabled !== false) { s.disabled = false; save(); }
  const r = await runner.start(s);
  return r.ok ? { ok: true, message: 'Bot démarré.' } : { ok: false, error: r.error || 'Démarrage impossible.' };
}

function actStop(s) {
  if (s.disabled !== true) { s.disabled = true; save(); }
  runner.stop(s.id);
  return { ok: true, message: 'Bot arrêté.' };
}

async function actUpdate(s) {
  if (s.suspended) return { ok: false, error: `Bot suspendu par l'équipe.${s.suspendedReason ? ` (${s.suspendedReason})` : ''}` };
  let diff;
  try {
    runner.stop(s.id);
    diff = runner.refreshSource(s);
  } catch (e) {
    return { ok: false, error: `Mise à jour impossible : ${e.message}` };
  }
  const changed = diff.added.length + diff.changed.length + diff.removed.length;
  if (!s.token) {
    save();
    return { ok: true, message: 'Code source mis à jour. Aucun token : le bot reste arrêté.', changed };
  }
  s.disabled = false;
  const r = await runner.start(s);
  if (!r.ok) {
    save();
    return { ok: false, error: `Code source mis à jour, mais démarrage impossible : ${r.error}`, changed };
  }
  save();
  return { ok: true, message: `Code source mis à jour et bot redémarré (${changed} fichier(s) modifié(s)).`, changed };
}

async function actToken(s, tokenValue) {
  const token = String(tokenValue ?? '').trim();
  if (!token || /\s/.test(token) || token.length < 20 || token.length > 200) {
    return { ok: false, error: 'Token invalide.' };
  }
  const cfg = loadConfig();
  if (token === cfg.token || (Array.isArray(data.subs) && data.subs.some(x => x.token === token && x.id !== s.id))) {
    return { ok: false, error: 'Ce token est déjà utilisé.' };
  }
  const old = s.token;
  s.token = token;
  const r = await runner.start(s);
  if (!r.ok) {
    s.token = old;
    try { runner.writeConfig(s); } catch {}
    if (old && !s.disabled) runner.start(s).catch?.(() => {});
    return { ok: false, error: r.error || 'Token refusé par Discord.' };
  }
  s.disabled = false;
  save();
  return { ok: true, message: `Token enregistré : ${r.name ? `le bot ${r.name} est démarré` : 'le bot est démarré'}.` };
}

function actStatus(s, body) {
  const text = String(body?.text ?? '').replace(/[\r\n]+/g, ' ').slice(0, 128);
  const type = STATUS_TYPES.includes(body?.type) ? body.type : 'Playing';
  const presence = PRESENCES.includes(body?.presence) ? body.presence : 'online';
  s.status = { text, type, presence };
  save();
  const c = runner.get(s.id);
  if (c) runner.applyStatus?.(c, s);
  return { ok: true, message: 'Statut mis à jour.' };
}

async function botDetail(s, isOwnerView) {
  const view = botView(s, { recoveryCode: true, owner: true });
  const c = runner.get(s.id);
  const servers = [];
  if (c?.guilds?.cache) {
    for (const g of c.guilds.cache.values()) {
      servers.push({
        id: g.id,
        name: g.name || String(g.id),
        members: Number(g.memberCount) || 0,
        icon: typeof g.iconURL === 'function' ? g.iconURL({ size: 64 }) : null,
      });
    }
    servers.sort((a, b) => b.members - a.members);
  }
  const errors = errorlog.recent(30, s.id).map(e => ({
    at: e.at, source: e.source, message: e.message, stack: e.stack || '',
  }));
  const invite = view.appId
    ? `https://discord.com/oauth2/authorize?client_id=${view.appId}&scope=bot+applications.commands&permissions=8`
    : null;
  const owner = await publicUser(s.ownerId);
  if (owner) view.owner = owner;
  return { ...view, servers, errors, invite, ownerView: Boolean(isOwnerView) };
}

function serversPayload(uid, isOwner) {
  if (isOwner) {
    const { botCount, personalBots, items } = blacklist.guildGroups({ extraClients: clientRef ? [clientRef] : [] });
    const servers = items.map(entry => ({
      id: entry.id,
      name: entry.name,
      members: entry.copies.reduce((m, g) => Math.max(m, Number(g.memberCount) || 0), 0),
      bots: entry.copies.length,
      vanity: (entry.copies.find(g => g.vanityURLCode) || {}).vanityURLCode || null,
    })).sort((a, b) => b.members - a.members || String(a.name).localeCompare(String(b.name), 'fr'));
    return { scope: 'owner', botCount, personalBots, servers };
  }
  const map = new Map();
  let botCount = 0;
  for (const s of visibleSubs(uid, false)) {
    const c = runner.get(s.id);
    if (!c || !c.user || !c.guilds?.cache) continue;
    botCount++;
    for (const g of c.guilds.cache.values()) {
      let entry = map.get(g.id);
      if (!entry) {
        entry = { id: g.id, name: g.name || String(g.id), members: 0, bots: [] };
        map.set(g.id, entry);
      }
      entry.members = Math.max(entry.members, Number(g.memberCount) || 0);
      entry.bots.push({ id: s.id, name: s.name || s.product || `Bot n°${s.id}`, product: s.product });
    }
  }
  const servers = [...map.values()].sort((a, b) => b.members - a.members || String(a.name).localeCompare(String(b.name), 'fr'));
  return { scope: 'client', botCount, personalBots: 0, servers };
}

function errorsPayload(uid, isOwner) {
  const subs = Array.isArray(data.subs) ? data.subs : [];
  const allowed = isOwner ? null : new Set(visibleSubs(uid, false).map(s => Number(s.id)));
  const items = errorlog.recent(200).filter(e => isOwner || (e.subId != null && allowed.has(Number(e.subId))));
  return {
    scope: isOwner ? 'owner' : 'client',
    total: items.length,
    errors: items.slice(0, 80).map(e => ({
      at: e.at, subId: e.subId, product: e.product || 'Manager', name: e.name || null,
      source: e.source || '', message: e.message || '', stack: e.stack || '',
    })),
  };
}

function overviewPayload(uid, isOwner) {
  const now = Date.now();
  const views = visibleSubs(uid, isOwner).map(s => botView(s));
  const count = st => views.filter(v => v.state === st).length;
  const expiring = views
    .filter(v => !v.expired && v.remainingMs !== null && v.remainingMs > 0 && v.remainingMs <= 7 * 86400000)
    .sort((a, b) => a.remainingMs - b.remainingMs);
  const products = {};
  for (const v of views) products[v.product] = (products[v.product] || 0) + 1;
  const out = {
    scope: isOwner ? 'owner' : 'client',
    generatedAt: now,
    bots: {
      total: views.length,
      online: count('online'),
      starting: count('starting'),
      offline: count('offline') + count('no_token'),
      stopped: count('stopped'),
      expired: count('expired'),
      suspended: count('suspended'),
    },
    expiring: expiring.slice(0, 8).map(v => ({
      id: v.id, product: v.product, name: v.name, remainingMs: v.remainingMs, expiresAt: v.expiresAt, state: v.state, ownerId: v.ownerId,
    })),
    products,
  };
  if (isOwner) {
    const subs = Array.isArray(data.subs) ? data.subs : [];
    const owners = new Set(subs.map(s => String(s.ownerId)));
    out.clients = owners.size;
    out.errors24h = errorlog.recent(200).filter(e => Number(e.at) >= now - 86400000).length;
    const groups = blacklist.guildGroups({ extraClients: clientRef ? [clientRef] : [] });
    out.servers = { count: groups.items.length, botCount: groups.botCount, personalBots: groups.personalBots };
    out.manager = {
      tag: clientRef?.user?.tag || null,
      ping: Number.isFinite(clientRef?.ws?.ping) ? clientRef.ws.ping : null,
      uptime: Number.isFinite(clientRef?.uptime) ? clientRef.uptime : null,
      guilds: clientRef?.guilds?.cache?.size ?? 0,
      sync: readSync(),
    };
  }
  return out;
}

async function statePayload(req) {
  const s = settings();
  const info = configInfo(s);
  const uid = currentUid(req);
  let user = null;
  if (uid) {
    const pub = await publicUser(uid);
    user = { ...pub, isOwner: isOwnerId(uid), role: isOwnerId(uid) ? 'owner' : 'client' };
  }
  return {
    brand: s.brand,
    configured: info.ok,
    info: { appId: info.appId, mode: info.mode, redirectUri: info.redirectUri, missing: info.missing },
    user,
  };
}

// ------------------------------- lecture du corps / routage -------------------------------

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 32768) {
        reject(httpError(413, 'Corps trop volumineux.'));
        try { req.destroy(); } catch {}
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return resolve({});
      try {
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
      } catch {
        reject(httpError(400, 'Corps JSON invalide.'));
      }
    });
    req.on('error', () => reject(httpError(400, 'Requête invalide.')));
  });
}

async function handle(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/auth/login') return handleLogin(req, res);
  if (method === 'GET' && pathname === '/auth/callback') return await handleCallback(req, res, url);
  if (method === 'GET' && pathname === '/auth/logout') {
    clearCookie(res, 'gp_session');
    return redirect(res, '/');
  }
  if (!pathname.startsWith('/api/')) {
    if (method === 'GET') return serveStatic(res, pathname);
    return json(res, 405, { error: 'Méthode non autorisée.' });
  }
  if (method === 'GET' && pathname === '/api/state') return json(res, 200, await statePayload(req));

  const uid = currentUid(req);
  if (!uid) return json(res, 401, { error: 'Connexion requise.' });
  const isOwner = isOwnerId(uid);

  if (method === 'GET' && pathname === '/api/bots') {
    const list = sortViews(visibleSubs(uid, isOwner).map(s => botView(s, { owner: isOwner })));
    return json(res, 200, { scope: isOwner ? 'owner' : 'client', bots: list });
  }
  if (method === 'GET' && pathname === '/api/overview') return json(res, 200, overviewPayload(uid, isOwner));
  if (method === 'GET' && pathname === '/api/servers') return json(res, 200, serversPayload(uid, isOwner));
  if (method === 'GET' && pathname === '/api/errors') return json(res, 200, errorsPayload(uid, isOwner));

  const m = /^\/api\/bots\/(\d+)(?:\/([a-z]+))?$/.exec(pathname);
  if (m) {
    const sub = findBot(m[1]);
    if (!sub) return json(res, 404, { error: 'Bot introuvable.' });
    if (!isOwner && String(sub.ownerId) !== String(uid)) return json(res, 403, { error: 'Accès refusé.' });
    if (method === 'GET' && !m[2]) return json(res, 200, await botDetail(sub, isOwner));
    if (method === 'POST' && m[2]) {
      let body;
      try { body = await readJson(req); } catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }
      let result;
      if (m[2] === 'start') result = await actStart(sub);
      else if (m[2] === 'stop') result = actStop(sub);
      else if (m[2] === 'restart') result = await actStart(sub);
      else if (m[2] === 'update') result = await actUpdate(sub);
      else if (m[2] === 'token') result = await actToken(sub, body.token);
      else if (m[2] === 'status') result = actStatus(sub, body);
      else return json(res, 404, { ok: false, error: 'Action inconnue.' });
      if (result.ok && m[2] === 'restart') result.message = 'Bot redémarré.';
      return json(res, result.ok ? 200 : 400, result);
    }
  }
  return json(res, 404, { error: 'Introuvable.' });
}

// ------------------------------- démarrage du serveur -------------------------------

function listen(serverInstance, port) {
  return new Promise((resolve, reject) => {
    const onError = e => { cleanup(); reject(e); };
    const onListening = () => { cleanup(); resolve(serverInstance.address()?.port || port); };
    const cleanup = () => { serverInstance.off('error', onError); serverInstance.off('listening', onListening); };
    serverInstance.once('error', onError);
    serverInstance.once('listening', onListening);
    serverInstance.listen(port, '0.0.0.0');
  });
}

async function detectPublicIp() {
  for (const url of ['https://api.ipify.org', 'https://ipv4.icanhazip.com', 'https://ifconfig.me/ip']) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const ip = (await res.text()).trim();
      if (/^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every(n => Number(n) <= 255)) return ip;
    } catch {}
  }
  return null;
}

function localAddresses() {
  const out = [];
  try {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) {
        if (a && a.family === 'IPv4' && !a.internal) out.push(a.address);
      }
    }
  } catch {}
  return out;
}

async function start(client, options = {}) {
  clientRef = client || clientRef;
  const s = settings();
  if (!s.enabled) {
    console.log('[web] Panneau web désactivé (webPanel.enabled = false).');
    return null;
  }
  if (server) return serverInfo;

  const forced = Number.isInteger(options.port) ? options.port : null;
  const configured = forced !== null ? forced : (s.port || s.envPort || 0);
  const fixed = forced !== null || configured > 0;
  const base = forced !== null ? forced : (configured > 0 ? configured : DEFAULT_PORT);
  const candidates = [];
  if (fixed) candidates.push(base);
  else for (let i = 0; i < PORT_FALLBACKS; i++) candidates.push(base + i);
  if (base !== 0) candidates.push(0);

  const instance = http.createServer((req, res) => {
    handle(req, res).catch(e => {
      console.error('[web]', e);
      if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Erreur interne du panneau.' });
      else try { res.end(); } catch {}
    });
  });
  instance.on('error', e => console.error('[web] serveur :', e.message));

  let lastError = null;
  for (const candidate of candidates) {
    try {
      const port = await listen(instance, candidate);
      server = instance;
      serverInfo = { port };
      const local = localAddresses().map(ip => `http://${ip}:${port}`);
      console.log(`[web] Panneau web démarré sur le port ${port} : ${local.join(', ') || `http://<ip-serveur>:${port}`}`);
      if (fixed && candidate !== base) {
        console.warn(`[web] Le port ${base} était indisponible : le panneau écoute sur le port ${port}.`);
      }
      if (s.publicUrl) console.log(`[web] URL publique configurée : ${s.publicUrl}`);
      detectPublicIp().then(ip => {
        if (ip) console.log(`[web] Depuis Internet : http://${ip}:${port}`);
      }).catch(() => {});
      const info = configInfo(settings());
      if (!info.ok) console.warn('[web] Connexion Discord non configurée : ajoute WEB_CLIENT_SECRET (ou webPanel.clientSecret) pour activer le bouton de connexion.');
      return serverInfo;
    } catch (e) {
      lastError = e;
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') break;
    }
  }
  const code = lastError?.code || '';
  console.error(`[web] Impossible de démarrer le panneau web${fixed ? ` sur le port ${base}` : ''} : ${lastError?.message || code || 'erreur inconnue'}${code === 'EADDRINUSE' ? ' (port déjà utilisé : choisis un autre port dans webPanel.port ou libère-le)' : ''}`);
  try { instance.close?.(); } catch {}
  return null;
}

function stop() {
  return new Promise(resolve => {
    if (!server) return resolve();
    const srv = server;
    server = null;
    serverInfo = null;
    try { srv.closeAllConnections?.(); } catch {}
    srv.close(() => resolve());
    setTimeout(resolve, 500);
  });
}

module.exports = {
  start,
  stop,
  settings,
  configInfo,
  signSession,
  verifySession,
  // exports utiles aux tests
  _test: { loadConfig, botView, overviewPayload, listSubs: visibleSubs, handle, states, knownUsers },
};
