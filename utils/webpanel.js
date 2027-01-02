// Panneau web Glow Bots : site de gestion des bots, servi directement par le manager.
// Connexion avec Discord (OAuth2, application du bot manager) : les owners voient et gèrent
// tous les bots, chaque client voit et gère ses propres bots.
// Le serveur écoute sur 0.0.0.0 (l'IP de l'hébergeur) et le port configuré (webPanel.port,
// sinon SERVER_PORT / PORT fournis par l'hébergeur, sinon 3000).
const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const os = require('os');
const crypto = require('crypto');
const { data, save } = require('./db');
const runner = require('./runner');
const errorlog = require('./errorlog');
const blacklist = require('./blacklist');
const botsettings = require('./botsettings');
const guildstats = require('./guildstats');
const live = require('./live');
const ptickets = require('./paneltickets');
const team = require('./team');

const ROOT = path.join(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'web');
const DATA_DIR = path.join(ROOT, 'data');
const CONFIG_FILE = path.join(ROOT, 'config.js');
const SECRET_FILE = path.join(DATA_DIR, 'web.json');
const AUDIT_FILE = path.join(DATA_DIR, 'web-audit.json');
const AUDIT_MAX = 400;
const SYNC_FILE = path.join(ROOT, '.github-sync.json');
const API = 'https://discord.com/api/v10';
const RELAY_URL = 'https://nth-oficiell.github.io/glow-oauth/oauth.html';
const SESSION_DAYS = 7;
const APP_SESSION_DAYS = 30; // appli Windows
const STATE_TTL_MS = 10 * 60 * 1000;
const USER_TTL_MS = 5 * 60 * 1000;
const DEFAULT_PORT = 3000;
const PORT_FALLBACKS = 20;

const STATIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/styles.css', 'styles.css'],
  ['/app.js', 'app.js'],
  ['/i18n-en.js', 'i18n-en.js'],
  ['/favicon.svg', 'favicon.svg'],
  ['/fredoka.woff2', 'fredoka.woff2'],
  ['/manifest.webmanifest', 'manifest.webmanifest'],
  ['/apple-touch-icon.png', 'apple-touch-icon.png'],
  ['/icon-512.png', 'icon-512.png'],
]);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const STATUS_TYPES = ['Playing', 'Watching', 'Listening', 'Competing', 'Streaming', 'Custom'];
const PRESENCES = ['online', 'idle', 'dnd', 'invisible'];
const STATE_ORDER = { online: 0, starting: 1, offline: 2, stopped: 3, no_token: 4, suspended: 5, retired: 6, expired: 7 };

let server = null;
let serverInfo = null;
let clientRef = null;
let configMtime = -1;
let configCache = null;
let cachedSecret = '';
let auditCache = null;
let ownerOverride = null; // utilisé uniquement par les tests
const states = new Map();
const knownUsers = new Map();
// Routes d'autres modules du manager servies sur le port du panneau (ex. callback OAuth2 Restore).
// Sur un hébergeur qui ne donne qu'un port public (SERVER_PORT), le panneau le garde et ces routes passent par lui.
const extraRoutes = new Map();
function publishRoutes() {
  globalThis.__glowPanelRoutes = {
    port: serverInfo?.port || 0,
    add(pathname, handler) {
      if (typeof handler !== 'function') return false;
      const p = String(pathname || '');
      if (!/^\/[A-Za-z0-9._~/-]+$/.test(p) || p.includes('..') || p.includes('//')) return false;
      if (p === '/' || p.startsWith('/api/') || p.startsWith('/auth/') || p === '/statut' || p === '/status') return false;
      if (extraRoutes.has(p)) return false;
      extraRoutes.set(p, handler);
      return true;
    },
    remove(pathname) { return extraRoutes.delete(String(pathname || '')); },
  };
}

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
  // La variable d'environnement WEB_PANEL_ENABLED, si elle est definie, peut desactiver/activer le panneau (sinon webPanel.enabled).
  const envEnabled = String(env.WEB_PANEL_ENABLED ?? '').trim();
  const rawEnabled = envEnabled !== '' ? envEnabled : w.enabled;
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
  const mode = s.redirectUri ? 'direct' : 'relay';
  return {
    ok: missing.length === 0,
    missing,
    appId: appId || null,
    mode,
    // 'pkce' = aucun secret requis (échange du code avec code_verifier) ; 'secret' = Client Secret fourni en plus.
    auth: s.clientSecret ? 'secret' : 'pkce',
    redirectUri: mode === 'relay' ? s.relayUrl : s.redirectUri,
    callbackPath: '/auth/callback',
  };
}

// ------------------------------- protections du navigateur -------------------------------

// Seul le site lui-même peut s'afficher, lancer des scripts et appeler l'API. Il ne peut pas être mis dans le cadre d'un autre site.
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'sha256-07s9h22HJX4fZtT/HOZWEUHOCEQc7gQUbBxwzjs97nw='",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://cdn.discordapp.com https://media.discordapp.net",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self' https://discord.com",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

// Une page d'un autre site ne peut rien envoyer au panneau avec le cookie de la personne.
function sameOrigin(req) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return true;
  const site = String(req.headers['sec-fetch-site'] || '');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = String(req.headers.origin || '');
  if (!origin) return true; // l'appli Windows n'envoie pas d'origine, elle n'a pas de cookie
  try { return new URL(origin).host === String(req.headers.host || ''); } catch { return false; }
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

// « Se déconnecter partout » : toute session créée avant cette date ne marche plus.
let revoked = null;
function revokedBefore(uid) {
  if (!revoked) { try { revoked = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8')).revoked || {}; } catch { revoked = {}; } }
  return Number(revoked[uid]) || 0;
}

function revokeAll(uid) {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8')); } catch {}
  raw.secret = raw.secret || webSecret();
  raw.revoked = { ...(raw.revoked || {}), [uid]: Date.now() };
  fs.writeFileSync(SECRET_FILE, JSON.stringify(raw, null, 2));
  revoked = raw.revoked;
}

function signSession(uid, days = SESSION_DAYS) {
  const payload = Buffer.from(JSON.stringify({ uid: String(uid), iat: Date.now(), exp: Date.now() + days * 86400000 })).toString('base64url');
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
    const cut = revokedBefore(obj.uid);
    if (cut && !(Number(obj.iat) > cut)) return null;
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

// L'appli Windows n'a pas de cookies : elle envoie sa session dans « Authorization ».
function appToken(req) {
  const m = /^Bearer ([\w\-.]{20,600})$/.exec(String(req.headers.authorization || ''));
  return m ? m[1] : '';
}

function currentUid(req) {
  return verifySession(appToken(req) || parseCookies(req).gp_session);
}

// ------------------------------- réponses HTTP -------------------------------

const gzip = require('util').promisify(zlib.gzip);
const wantsGzip = res => /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''));

// Les grosses réponses partent compressées, hors du fil principal : les bots n'attendent pas.
function json(res, status, obj) {
  if (res.headersSent) return;
  const body = Buffer.from(JSON.stringify(obj)), small = body.length < 1400 || !wantsGzip(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...(small ? {} : { 'Content-Encoding': 'gzip' }) });
  if (small) return void res.end(body);
  zlib.gzip(body, { level: 4 }, (e, z) => (e ? res.destroy() : res.end(z)));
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

function setupPage(res, brand) {
  return html(res, 503, pageShell(brand, 'Connexion Discord indisponible',
    `<h1>Connexion Discord indisponible</h1>` +
    `<p>Le bot manager n'est pas encore connecté à Discord : l'identifiant de son application est introuvable.</p>` +
    `<p>Aucun secret n'est nécessaire. Vérifie que le manager est bien démarré (token valide dans <code>config.js</code>), puis recharge cette page.</p>` +
    `<a class="btn" href="/">Retour</a>`));
}

// Les fichiers du site : lus et compressés une fois, puis « rien de neuf » (304) tant qu'un /sync ne les change pas.
const staticCache = new Map(); // nom -> { stamp, buf, gz, tag }
async function staticFile(name) {
  const file = path.join(WEB_DIR, name), st = await fs.promises.stat(file), stamp = `${st.mtimeMs}-${st.size}`;
  const old = staticCache.get(name);
  if (old?.stamp === stamp) return old;
  const buf = await fs.promises.readFile(file);
  const f = { stamp, buf, gz: /\.(js|css|html|svg|webmanifest|txt)$/.test(name) ? await gzip(buf, { level: 9 }) : null, tag: crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 16) };
  staticCache.set(name, f);
  return f;
}

async function serveStatic(res, pathname) {
  const name = STATIC_FILES.get(pathname);
  if (!name) return json(res, 404, { error: 'Introuvable.' });
  try {
    const f = await staticFile(name), zip = f.gz && wantsGzip(res), tag = `"${f.tag}${zip ? '-gz' : ''}"`;
    const head = { 'Cache-Control': name.endsWith('.woff2') ? 'public, max-age=604800' : 'no-cache', ETag: tag, Vary: 'Accept-Encoding' };
    if (String(res.req?.headers['if-none-match'] || '').includes(tag)) { res.writeHead(304, head); return void res.end(); }
    const body = zip ? f.gz : f.buf;
    res.writeHead(200, { ...head, 'Content-Type': MIME[path.extname(name)] || 'application/octet-stream', 'Content-Length': body.length, ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
    res.end(body);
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

// Connexion depuis l'appli Windows : Discord s'ouvre dans le navigateur, puis on renvoie un code à l'appli,
// sur ce même PC (127.0.0.1) et nulle part ailleurs. Le code sert une fois, avec le secret que seule l'appli connaît.
const APP_CODE_MS = 2 * 60 * 1000;
const appCodes = new Map();

function appLogin(params) {
  const port = Number(params.get('app'));
  const state = params.get('state') || '';
  const challenge = params.get('challenge') || '';
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[\w-]{20,128}$/.test(state) || !/^[\w-]{43}$/.test(challenge)) return null;
  return { port, state, challenge };
}

function appCode(uid, app) {
  const now = Date.now();
  for (const [k, v] of appCodes) if (v.exp <= now) appCodes.delete(k);
  const code = rand(24);
  appCodes.set(code, { uid: String(uid), challenge: app.challenge, exp: now + APP_CODE_MS });
  return `http://127.0.0.1:${app.port}/?code=${code}&state=${app.state}`;
}

function appSession(body) {
  const entry = appCodes.get(String(body.code || ''));
  appCodes.delete(String(body.code || ''));
  const proof = crypto.createHash('sha256').update(String(body.verifier || '')).digest('base64url');
  if (!entry || entry.exp <= Date.now() || !safeEqual(entry.challenge, proof)) return null;
  return { token: signSession(entry.uid, APP_SESSION_DAYS) };
}

// Connexion de l'appli sans passer par la page du manager : le navigateur va directement sur Discord, qui
// revient sur la page https de relais (GitHub Pages) ; elle renvoie le code à l'appli sur 127.0.0.1.
// L'appli envoie ensuite le code et sa preuve PKCE ici : le manager échange le code avec Discord et rend
// une session de 30 jours. Sans preuve PKCE valide, Discord refuse et aucune session n'est créée.
async function appDiscordSession(req, res) {
  const s = settings();
  const info = configInfo(s);
  if (!info.ok) return json(res, 400, { error: 'La connexion Discord n’est pas disponible sur ce manager (identifiant d’application introuvable).' });
  if (info.mode !== 'relay') return json(res, 400, { error: 'Ce manager utilise sa propre adresse de redirection : la connexion passe par sa page de connexion.' });
  let body;
  try { body = await readJson(req, 4096); } catch (e) { return json(res, e.status || 400, { error: e.message || 'Demande invalide.' }); }
  const code = String(body.code || '');
  const verifier = String(body.verifier || '');
  if (!/^[A-Za-z0-9._~-]{10,200}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return json(res, 400, { error: 'Connexion expirée, recommence.' });
  }
  let tokRes;
  let tokJson = {};
  try {
    const form = new URLSearchParams({
      client_id: info.appId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: info.redirectUri,
      code_verifier: verifier,
    });
    if (s.clientSecret) form.set('client_secret', s.clientSecret);
    tokRes = await fetch(`${API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    tokJson = await tokRes.json().catch(() => ({}));
  } catch (e) {
    return json(res, 502, { error: `Impossible de contacter Discord : ${e.message}` });
  }
  if (!tokRes.ok || !tokJson.access_token) {
    console.warn('[web] échange OAuth2 appli refusé :', tokJson.error || tokRes.status);
    return json(res, 400, { error: explainOAuth(tokJson) });
  }
  let me = {};
  try {
    const meRes = await fetch(`${API}/users/@me`, { headers: { Authorization: `Bearer ${tokJson.access_token}` } });
    me = await meRes.json().catch(() => ({}));
  } catch {}
  if (!me.id) return json(res, 400, { error: 'Profil illisible : impossible de lire le profil Discord.' });
  const pubMe = toPublicUser(me);
  knownUsers.set(String(me.id), { at: Date.now(), user: pubMe });
  logAudit({ id: pubMe.id, name: pubMe.globalName || pubMe.username || pubMe.id }, 'login', "Connexion à l'appli via Discord");
  return json(res, 200, { token: signSession(me.id, APP_SESSION_DAYS) });
}

function handleLogin(req, res, url) {
  const s = settings();
  const app = url.searchParams.has('app') ? appLogin(url.searchParams) : undefined;
  if (app === null) return errorPage(res, 400, s.brand, 'Lien incomplet', "Relance la connexion depuis l'appli.");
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
  // PKCE (S256) : l'échange du code se fait sans Client Secret (auth 'none' + code_verifier).
  const verifier = rand(32);
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  states.set(token, { exp: now + STATE_TTL_MS, callback, redirectUri: info.redirectUri, mode, verifier, app });
  const stateParam = mode === 'relay' ? encodeState({ u: callback, n: token }) : token;
  const params = new URLSearchParams({
    client_id: info.appId,
    response_type: 'code',
    redirect_uri: info.redirectUri,
    scope: 'identify',
    state: stateParam,
    code_challenge: challenge,
    code_challenge_method: 'S256',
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
    const form = new URLSearchParams({
      client_id: info.appId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: entry.redirectUri,
      code_verifier: entry.verifier || '',
    });
    if (s.clientSecret) form.set('client_secret', s.clientSecret);
    tokRes = await fetch(`${API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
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
  const pubMe = toPublicUser(me);
  knownUsers.set(String(me.id), { at: Date.now(), user: pubMe });
  logAudit({ id: pubMe.id, name: pubMe.globalName || pubMe.username || pubMe.id }, 'login', entry.app ? "Connexion à l'appli via Discord" : 'Connexion au panneau via Discord');
  clearCookie(res, 'gp_oauth');
  if (entry.app) return redirect(res, appCode(me.id, entry.app));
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
  if (typeof ownerOverride === 'function') return Boolean(ownerOverride(String(uid)));
  const owners = loadConfig().ownerIds || [];
  return Array.isArray(owners) && owners.map(String).includes(String(uid));
}

// Un owner peut passer en « mode client » : il garde alors uniquement les droits
// d'un client (ses propres bots, aucune action owner) jusqu'a ce qu'il revienne.
function clientView(req) {
  return (appToken(req) ? req.headers['x-glow-view'] : parseCookies(req).gp_view) === 'client';
}

function filesEnabled() {
  return loadConfig().webPanel?.files !== false;
}

function effectiveOwner(req, uid) {
  return isOwnerId(uid) && !clientView(req);
}

// Le client du bot, ou un ami avec qui il l'a partagé.
function canSee(s, uid) {
  return String(s.ownerId) === String(uid) || (Array.isArray(s.shared) && s.shared.includes(String(uid)));
}
const isShared = (s, uid) => String(s.ownerId) !== String(uid) && canSee(s, uid);

async function actShare(s, body, actor) {
  const id = String(body.userId || '').trim();
  if (!/^\d{17,20}$/.test(id)) return { ok: false, error: 'Identifiant Discord invalide.' };
  if (id === String(s.ownerId)) return { ok: false, error: 'C’est déjà le propriétaire du bot.' };
  const list = Array.isArray(s.shared) ? s.shared : [];
  if (body.remove) s.shared = list.filter(x => x !== id);
  else {
    if (list.includes(id)) return { ok: false, error: 'Cette personne a déjà accès.' };
    if (list.length >= 5) return { ok: false, error: '5 personnes au plus.' };
    s.shared = [...list, id];
  }
  save();
  const pub = await publicUser(id);
  logAudit(actor, 'share', `Bot n°${s.id} : accès ${body.remove ? 'retiré à' : 'partagé avec'} ${pub?.username || id}`, targetOf(s));
  return { ok: true, message: body.remove ? 'Accès retiré.' : 'Accès partagé. Cette personne voit le bot en se connectant au panel.' };
}

function visibleSubs(uid, isOwner) {
  const subs = Array.isArray(data.subs) ? data.subs : [];
  return isOwner ? subs.slice() : subs.filter(s => canSee(s, uid));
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
  else if (runner.retired(s.product)) state = 'retired';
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
    avatar: (online ? c.user.displayAvatarURL({ extension: 'png', size: 128 }) : null) || s.avatar || productPictures()[s.product] || null,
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

// ------------------------------- journal d'activité -------------------------------

function readAudit() {
  if (Array.isArray(auditCache)) return auditCache;
  try {
    const raw = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8'));
    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw?.entries) ? raw.entries : []);
    auditCache = arr.slice(-AUDIT_MAX);
  } catch {
    auditCache = [];
  }
  return auditCache;
}

function writeAudit() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${AUDIT_FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ entries: readAudit().slice(-AUDIT_MAX) }, null, 2));
    fs.renameSync(tmp, AUDIT_FILE);
  } catch (e) {
    console.error('[web] écriture du journal d’activité impossible :', e.message);
  }
}

// Enregistre une action du panneau. ownerId sert au filtrage : un client ne voit que ce qui concerne ses bots ou ses propres actions.
function logAudit(actor, action, detail, opts = {}) {
  const who = actor && typeof actor === 'object' ? actor : { id: '', name: '' };
  const list = readAudit();
  list.push({
    at: Date.now(),
    uid: String(who.id || ''),
    actor: String(who.name || who.id || ''),
    action: String(action || ''),
    detail: String(detail || '').slice(0, 300),
    subId: opts.subId != null ? Number(opts.subId) : null,
    product: opts.product || null,
    ownerId: opts.ownerId != null ? String(opts.ownerId) : String(who.id || ''),
  });
  if (list.length > AUDIT_MAX) list.splice(0, list.length - AUDIT_MAX);
  cacheAudit(list);
  if (action !== 'login') {
    try {
      const sub = opts.subId != null ? (require('./db').data.subs || []).find(x => x.id === Number(opts.subId)) : null;
      require('./botlog').log(opts.kind || 'web', { sub, actor: who.id || null, lines: [String(detail || action).slice(0, 300)] });
    } catch {}
  }
}

function cacheAudit(list) {
  auditCache = list;
  writeAudit();
}

async function actorOf(uid) {
  const pub = await publicUser(uid);
  return { id: String(uid), name: pub?.globalName || pub?.username || String(uid) };
}

function targetOf(s) {
  return { subId: s.id, product: s.product, ownerId: s.ownerId };
}

function auditPayload(uid, isOwner) {
  const entries = readAudit().slice().reverse().filter(e => isOwner || String(e.ownerId) === String(uid));
  return { scope: isOwner ? 'owner' : 'client', total: entries.length, entries: entries.slice(0, 120) };
}

// ------------------------------- actions sur les bots -------------------------------

function suspendedMsg(s) {
  return `Bot suspendu par l'équipe.${s.suspendedReason ? ` (${s.suspendedReason})` : ''}`;
}

async function actStart(s, actor, action = 'start') {
  if (s.suspended) return { ok: false, error: suspendedMsg(s) };
  if (s.expired || (s.expiresAt && Number(s.expiresAt) <= Date.now())) return { ok: false, error: 'Abonnement expiré.' };
  if (!s.token) return { ok: false, error: 'Aucun token enregistré. Utilise « Changer le token ».' };
  if (s.disabled !== false) { s.disabled = false; save(); }
  const r = await runner.start(s);
  if (!r.ok) return { ok: false, error: r.error || 'Démarrage impossible.' };
  logAudit(actor, action, action === 'restart' ? `Bot n°${s.id} redémarré` : `Bot n°${s.id} démarré`, targetOf(s));
  return { ok: true, message: action === 'restart' ? 'Bot redémarré.' : 'Bot démarré.' };
}

function actStop(s, actor) {
  if (s.disabled !== true) { s.disabled = true; save(); }
  runner.stop(s.id);
  logAudit(actor, 'stop', `Bot n°${s.id} arrêté`, targetOf(s));
  return { ok: true, message: 'Bot arrêté.' };
}

async function actUpdate(s, actor) {
  if (s.suspended) return { ok: false, error: suspendedMsg(s) };
  let diff;
  try {
    runner.stop(s.id);
    diff = runner.refreshSource(s);
  } catch (e) {
    return { ok: false, error: `Mise à jour impossible : ${e.message}` };
  }
  const changed = diff.added.length + diff.changed.length + diff.removed.length;
  logAudit(actor, 'update', `Code du bot n°${s.id} mis à jour (${changed} fichier(s))`, targetOf(s));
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

async function actToken(s, tokenValue, actor) {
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
  logAudit(actor, 'token', `Token du bot n°${s.id} changé et bot démarré`, targetOf(s));
  return { ok: true, message: `Token enregistré : ${r.name ? `le bot ${r.name} est démarré` : 'le bot est démarré'}.` };
}

function actStatus(s, body, actor) {
  const text = String(body?.text ?? '').replace(/[\r\n]+/g, ' ').slice(0, 128);
  const type = STATUS_TYPES.includes(body?.type) ? body.type : 'Playing';
  const presence = PRESENCES.includes(body?.presence) ? body.presence : 'online';
  s.status = { ...(s.status || {}), text, type, presence };
  save();
  const c = runner.get(s.id);
  if (c) runner.applyStatus?.(c, s);
  logAudit(actor, 'status', `Statut du bot n°${s.id} : « ${text} » (${type}, ${presence})`, targetOf(s));
  return { ok: true, message: 'Statut mis à jour.' };
}

function actRename(s, name, actor) {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!clean) return { ok: false, error: 'Nom invalide (1 à 40 caractères).' };
  const old = s.name || s.product;
  s.name = clean;
  save();
  logAudit(actor, 'rename', `Bot n°${s.id} renommé : « ${old} » → « ${clean} »`, targetOf(s));
  return { ok: true, message: `Bot renommé en « ${clean} ».` };
}

async function actExtend(s, days, actor) {
  const n = Math.floor(Number(days));
  if (!Number.isFinite(n) || n < 1 || n > 365) return { ok: false, error: 'Nombre de jours invalide (1 à 365).' };
  const wasExpired = Boolean(s.expired) || (s.expiresAt && Number(s.expiresAt) <= Date.now());
  const base = Math.max(Number(s.expiresAt) || 0, Date.now());
  s.expiresAt = base + n * 86400000;
  delete s.expired;
  save();
  logAudit(actor, 'extend', `Abonnement du bot n°${s.id} prolongé de ${n} jour(s)`, targetOf(s));
  let extra = '';
  if (wasExpired && s.token && !s.disabled && !s.suspended) {
    try {
      const r = await runner.start(s);
      if (r.ok) extra = ' Le bot est redémarré.';
    } catch {}
  }
  const date = new Date(s.expiresAt).toLocaleDateString('fr-FR');
  return { ok: true, message: `Abonnement prolongé de ${n} jour(s) — expire le ${date}.${extra}`, expiresAt: s.expiresAt };
}

async function actSuspend(s, reason, actor) {
  if (s.suspended) return { ok: false, error: 'Ce bot est déjà suspendu.' };
  s.suspended = true;
  s.suspendedReason = String(reason ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300) || "Suspension par l'équipe.";
  s.suspendedAt = Date.now();
  s.disabled = true;
  save();
  runner.stop(s.id);
  try { runner.writeConfig(s); } catch {}
  logAudit(actor, 'suspend', `Bot n°${s.id} suspendu : ${s.suspendedReason}`, targetOf(s));
  try {
    const u = await clientRef?.users?.fetch?.(s.ownerId);
    if (u?.send) {
      const { text, sep, v2 } = require('./ui');
      await u.send({
        ...v2([text('## Bot suspendu'), sep(), text(`Votre bot n°${s.id} (**${s.product}**) a été suspendu par l'équipe.\n**Raison :** ${s.suspendedReason}\n\nContactez le support pour plus d'informations.`)]),
        allowedMentions: { parse: [] },
      });
    }
  } catch {}
  return { ok: true, message: 'Bot suspendu.' };
}

async function actUnsuspend(s, actor) {
  if (!s.suspended) return { ok: false, error: "Ce bot n'est pas suspendu." };
  delete s.suspended;
  delete s.suspendedReason;
  delete s.suspendedAt;
  s.disabled = false;
  save();
  try { runner.writeConfig(s); } catch {}
  logAudit(actor, 'unsuspend', `Bot n°${s.id} réactivé`, targetOf(s));
  let note = 'Le bot est réactivé.';
  if (s.token && !s.expired && Number(s.expiresAt || 0) > Date.now()) {
    try {
      const r = await runner.start(s);
      note = r.ok ? 'Le bot est réactivé et redémarré.' : `Le bot est réactivé mais le démarrage a échoué : ${r.error}`;
    } catch (e) {
      note = `Le bot est réactivé mais le démarrage a échoué : ${e.message}`;
    }
  } else if (!s.token) {
    note = 'Le bot est réactivé. Le client doit enregistrer un token.';
  }
  return { ok: true, message: note };
}

async function actDelete(s, actor) {
  const subs = Array.isArray(data.subs) ? data.subs : [];
  const idx = subs.findIndex(x => String(x.id) === String(s.id));
  if (idx === -1) return { ok: false, error: 'Bot introuvable ou déjà supprimé.' };
  const info = targetOf(s);
  runner.stop(s.id);
  try { fs.rmSync(runner.dirOf(s), { recursive: true, force: true }); } catch (e) { console.error('[web] suppression du dossier impossible :', e.message); }
  subs.splice(idx, 1);
  save();
  logAudit(actor, 'delete', `Bot n°${s.id} (${s.product}) supprimé définitivement`, info);
  try {
    const u = await clientRef?.users?.fetch?.(s.ownerId);
    const { text, sep, v2 } = require('./ui');
    if (u?.send) await u.send({ ...v2([text('## Bot supprimé'), sep(), text(`Votre bot n°${s.id} (**${s.product}**) a été supprimé par l'équipe.`)]), allowedMentions: { parse: [] } });
  } catch {}
  return { ok: true, message: `Bot n°${s.id} supprimé.` };
}

async function runPool(items, limit, worker) {
  let next = 0;
  const run = async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

async function actBulk(uid, isOwner, action, actor) {
  if (action === 'update') return { ok: false, error: 'Le code des bots se met à jour seulement avec /sync.' };
  const labels = { start: 'démarré(s)', stop: 'arrêté(s)', restart: 'redémarré(s)' };
  if (!labels[action]) return { ok: false, error: 'Action groupée inconnue.' };
  const now = Date.now();
  const subs = visibleSubs(uid, isOwner);
  const eligible = s => {
    if (action === 'stop') return Boolean(runner.get(s.id) || runner.isRunning?.(s.id)) || s.disabled !== true;
    if (s.suspended || runner.retired(s.product)) return false;
    if (!s.token) return false;
    if (action === 'update') return true;
    if (s.expired || (s.expiresAt && Number(s.expiresAt) <= now)) return false;
    return true;
  };
  const list = subs.filter(eligible);
  let done = 0;
  const errors = [];
  await runPool(list, 4, async s => {
    try {
      if (action === 'stop') {
        if (s.disabled !== true) { s.disabled = true; save(); }
        runner.stop(s.id);
        done++;
        return;
      }
      if (action === 'update') {
        runner.stop(s.id);
        runner.refreshSource(s);
        if (s.token && !s.expired) {
          s.disabled = false;
          const r = await runner.start(s);
          if (!r.ok) { errors.push(`n°${s.id} : ${r.error}`); return; }
        }
        save();
        done++;
        return;
      }
      if (s.expired || (s.expiresAt && Number(s.expiresAt) <= now)) { errors.push(`n°${s.id} : abonnement expiré`); return; }
      if (s.disabled !== false) { s.disabled = false; save(); }
      const r = await runner.start(s);
      if (r.ok) done++;
      else errors.push(`n°${s.id} : ${r.error}`);
    } catch (e) {
      errors.push(`n°${s.id} : ${e.message}`);
    }
  });
  logAudit(actor, `bulk_${action}`, `Action groupée « ${action} » : ${done}/${list.length} bot(s) ${labels[action]}`, { ownerId: isOwner ? String(uid) : String(uid) });
  return {
    ok: true,
    done,
    total: list.length,
    failed: errors.length,
    errors: errors.slice(0, 10),
    message: `${done}/${list.length} bot(s) ${labels[action]}${errors.length ? ` · ${errors.length} échec(s)` : ''}.`,
  };
}

// ------------------------------- blacklist globale (owners) -------------------------------

function usernameOf(id) {
  const known = knownUser(id);
  return known && known.username && known.username !== 'Utilisateur' ? known.username : null;
}

// Blacklists des bots du produit Blacklist : stockées par le bot dans Buyer/<id>/data/db.json
// sous la forme { utilisateurId: { reason, date, authorId } }.
function productBlacklistLists() {
  const lists = [];
  for (const s of Array.isArray(data.subs) ? data.subs : []) {
    if (String(s.product || '').toLowerCase() !== 'blacklist') continue;
    let raw = null;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(runner.dirOf(s), 'data', 'db.json'), 'utf8'));
    } catch { continue; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const items = Object.entries(raw)
      .filter(([id, e]) => /^\d{15,21}$/.test(id) && e && typeof e === 'object')
      .map(([id, e]) => ({
        id,
        username: usernameOf(id),
        reason: String(e.reason || '').slice(0, 300),
        at: Number(e.date ?? e.at) || null,
        by: e.authorId ? String(e.authorId) : null,
      }))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
    if (!items.length) continue;
    lists.push({ subId: s.id, name: s.name || s.product || `Bot n°${s.id}`, items: items.slice(0, 200) });
  }
  return lists;
}

function blacklistPayload() {
  const items = blacklist.list().map(e => ({ ...e, username: usernameOf(e.id) })).sort((a, b) => (b.at || 0) - (a.at || 0));
  return { scope: 'owner', total: items.length, items, botLists: productBlacklistLists() };
}

async function actBlacklistAdd(userId, reason, actor) {
  const id = String(userId ?? '').trim();
  if (!/^\d{15,21}$/.test(id)) return { ok: false, error: 'ID Discord invalide (15 à 21 chiffres).' };
  const cfg = loadConfig();
  if ((cfg.ownerIds || []).map(String).includes(id)) return { ok: false, error: 'Impossible de blacklister un owner.' };
  let pub = null;
  try { pub = await publicUser(id); } catch {}
  const name = pub && pub.username && pub.username !== 'Utilisateur' ? pub.username : id;
  const cleanReason = String(reason ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
  const was = blacklist.isBlacklisted(id);
  blacklist.add(id, { by: actor?.id, reason: cleanReason });
  let r = { bots: 0, guilds: 0, banned: 0, failed: 0 };
  try {
    r = await blacklist.banEverywhere(id, { extraClients: clientRef ? [clientRef] : [] });
  } catch (e) {
    console.error('[web] blacklist :', e.message);
  }
  logAudit(actor, 'bl_add', `Blacklist : ${name} (${id}) — ${r.banned}/${r.guilds} serveur(s) banni(s)`, { ownerId: actor?.id || '' });
  const tail = r.guilds ? '' : " Aucun serveur accessible pour le moment : il sera banni dès qu'un bot le recevra.";
  return {
    ok: true,
    banned: r.banned,
    guilds: r.guilds,
    failed: r.failed,
    message: `${was ? 'Blacklist mise à jour' : 'Utilisateur blacklisté'} : ${r.banned}/${r.guilds} serveur(s) banni(s)${r.failed ? ` · ${r.failed} échec(s)` : ''}.${tail}`,
  };
}

async function actBlacklistRemove(userId, actor) {
  const id = String(userId ?? '').trim();
  if (!id) return { ok: false, error: 'ID Discord manquant.' };
  if (!blacklist.remove(id)) return { ok: false, error: "Cet utilisateur n'est pas dans la blacklist." };
  let r = { bots: 0, guilds: 0, unbanned: 0, absent: 0, failed: 0 };
  try {
    r = await blacklist.unbanEverywhere(id, { extraClients: clientRef ? [clientRef] : [] });
  } catch (e) {
    console.error('[web] blacklist :', e.message);
  }
  logAudit(actor, 'bl_remove', `Blacklist retirée : ${id} — ${r.unbanned} serveur(s) déban(n)i(s)`, { ownerId: actor?.id || '' });
  return {
    ok: true,
    unbanned: r.unbanned,
    absent: r.absent,
    failed: r.failed,
    message: `Retiré de la blacklist : ${r.unbanned} serveur(s) déban(n)i(s)${r.failed ? ` · ${r.failed} échec(s)` : ''}.`,
  };
}

// ------------------------------- maintenance de la boutique (owners) -------------------------------

const DEFAULT_MAINTENANCE = 'Les achats et renouvellements sont temporairement suspendus. Merci de réessayer plus tard.';

function actMaintenance(body, actor) {
  data.maintenance ??= { enabled: false, message: '' };
  if (body?.enabled) {
    const message = String(body?.message ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300) || DEFAULT_MAINTENANCE;
    data.maintenance = { enabled: true, message, by: actor?.id, since: Date.now() };
    save();
    logAudit(actor, 'maintenance', `Maintenance de la boutique activée : ${message}`, { ownerId: actor?.id || '' });
    return { ok: true, message: 'Maintenance activée.', maintenance: { ...data.maintenance } };
  }
  data.maintenance = { enabled: false, message: '' };
  save();
  logAudit(actor, 'maintenance', 'Maintenance de la boutique désactivée', { ownerId: actor?.id || '' });
  return { ok: true, message: 'Maintenance désactivée.', maintenance: { ...data.maintenance } };
}


// Remboursement : la commande sort des ventes, ses bots s'arrêtent (ou perdent les mois renouvelés) et le client est prévenu.
async function actRefund(body, actor) {
  const o = (data.orders || []).find(x => String(x.id) === String(body?.id || ''));
  if (!o || o.status !== 'accepted') return { ok: false, error: 'Commande introuvable ou pas encore payée.' };
  const reason = String(body?.reason ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
  for (const it of o.items || []) {
    if (!it.renewSubId) continue;
    const s = (data.subs || []).find(x => x.id === it.renewSubId);
    if (s) s.expiresAt = require('./dates').addMonths(s.expiresAt, -(it.months || 0));
  }
  const stopped = (data.subs || []).filter(x => x.orderId === o.id);
  const renewed = (o.items || []).some(it => it.renewSubId);
  for (const s of stopped) { runner.stop(s.id); s.expired = true; s.expiresAt = Date.now(); }
  o.status = 'refunded';
  o.refundedAt = Date.now();
  save();
  logAudit(actor, 'refund', `Commande ${o.id} remboursée (${o.total} €)${reason ? ` : ${reason}` : ''}`, { ownerId: String(o.userId) });
  try {
    const u = await clientRef?.users?.fetch?.(o.userId);
    const { text, sep, v2 } = require('./ui');
    if (u?.send) await u.send({ ...v2([text('## Commande remboursée'), sep(), text(`Ta commande \`${o.id}\` a été remboursée (${o.total} €).${reason ? `\nRaison : ${reason}` : ''}${renewed ? '\nLes mois ajoutés par cette commande sont retirés.' : ''}${stopped.length ? '\nLes bots de cette commande sont arrêtés.' : ''}`)]), allowedMentions: { parse: [] } });
  } catch {}
  return { ok: true, message: 'Commande remboursée, client prévenu.' };
}

// Créateur de messages : envoie un container (titre, texte, image, bouton lien) dans un salon d'un serveur du bot.
// Créateur de messages : container (titre, texte, image, bouton lien) ou message classique, tout de suite ou plus tard.
function checkMsg(b) {
  const m = {
    guild: String(b?.guild || ''), channel: String(b?.channel || ''),
    title: String(b?.title || '').trim().slice(0, 200), text: String(b?.text || '').trim().slice(0, 3800),
    image: String(b?.image || '').trim(), label: String(b?.label || '').trim().slice(0, 80), link: String(b?.link || '').trim(),
    color: /^#?[0-9a-f]{6}$/i.test(String(b?.color || '')) ? String(b.color).replace('#', '') : '5865F2', plain: !!b?.plain,
  };
  if (!m.title && !m.text && !m.image) return { error: 'Écris au moins un titre, un texte ou une image.' };
  if (m.image && !(/^https:\/\/\S+$/.test(m.image) && URL.canParse(m.image))) return { error: 'Le lien de l’image doit commencer par https://' };
  if ((m.label || m.link) && !(m.label && /^https?:\/\/\S+$/.test(m.link) && URL.canParse(m.link))) return { error: 'Pour le bouton, il faut un texte et un lien http(s).' };
  return { m };
}
// Image d'un message classique : téléchargée avec une limite, sinon un lien vers un fichier énorme remplit la mémoire de tous les bots.
const IMAGE_MAX = 10 * 1024 * 1024;
async function fetchImage(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`image introuvable (${res.status})`);
  const parts = [];
  let size = 0;
  for await (const chunk of res.body || []) {
    size += chunk.length;
    if (size > IMAGE_MAX) throw new Error('image trop lourde (10 Mo maximum)');
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
async function deliver(sub, m) {
  const c = runner.get(sub.id);
  const ch = c?.channels?.cache?.get(m.channel);
  if (!ch || !ch.isTextBased?.() || ch.guild?.id !== m.guild) return { ok: false, error: 'Salon introuvable (le bot doit être en ligne).' };
  const D = require('discord.js');
  const button = m.label ? [new D.ActionRowBuilder().addComponents(new D.ButtonBuilder().setStyle(D.ButtonStyle.Link).setLabel(m.label).setURL(m.link))] : [];
  let payload;
  if (m.plain) {
    const content = [m.title && `## ${m.title}`, m.text].filter(Boolean).join('\n').slice(0, 2000);
    payload = { content: content || undefined, components: button, allowedMentions: { parse: [] } };
    if (m.image) try { payload.files = [{ attachment: await fetchImage(m.image), name: /\.gif(\?|$)/i.test(m.image) ? 'image.gif' : 'image.png' }]; } catch (e) { return { ok: false, error: `Image illisible : ${String(e.message || e).slice(0, 120)}` }; }
  } else {
    const k = new D.ContainerBuilder().setAccentColor(parseInt(m.color, 16));
    const tx = s => new D.TextDisplayBuilder().setContent(s);
    if (m.title) k.addTextDisplayComponents(tx(`## ${m.title}`));
    if (m.title && (m.text || m.image)) k.addSeparatorComponents(new D.SeparatorBuilder());
    if (m.text) k.addTextDisplayComponents(tx(m.text));
    if (m.image) k.addMediaGalleryComponents(new D.MediaGalleryBuilder().addItems(new D.MediaGalleryItemBuilder().setURL(m.image)));
    for (const r of button) k.addActionRowComponents(r);
    payload = { components: [k], flags: D.MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
  }
  try { await require('./decor').brut(() => ch.send(payload)); } catch (e) { return { ok: false, error: `Discord a refusé : ${String(e.message || e).slice(0, 120)}` }; }
  return { ok: true, channelName: ch.name };
}
async function actSend(sub, b, actor) {
  const { m, error } = checkMsg(b);
  if (error) return { ok: false, error };
  const at = Number(b?.at) || 0;
  if (at) {
    if (at < Date.now() + 30_000 || at > Date.now() + 365 * 86400_000) return { ok: false, error: 'Choisis une date dans le futur (moins d’un an).' };
    const ch = runner.get(sub.id)?.channels?.cache?.get(m.channel);
    if (!ch) return { ok: false, error: 'Salon introuvable (le bot doit être en ligne).' };
    data.msgQueue ||= [];
    if (data.msgQueue.filter(x => x.subId === sub.id).length >= 50) return { ok: false, error: '50 messages programmés maximum par bot.' };
    data.msgQueue.push({ id: `${Date.now()}${Math.random().toString(36).slice(2, 6)}`, subId: sub.id, at, msg: m, by: actor?.name || '', channelName: ch.name });
    save();
    logAudit(actor, 'message', `Bot n°${sub.id} : message programmé dans #${ch.name}`, targetOf(sub));
    return { ok: true, message: 'Message programmé.' };
  }
  const r = await deliver(sub, m);
  if (!r.ok) return r;
  logAudit(actor, 'message', `Bot n°${sub.id} : message envoyé dans #${r.channelName}`, targetOf(sub));
  return { ok: true, message: 'Message envoyé.' };
}
// Envoie les messages programmés à l'heure (vérifié toutes les 20 s). Un bot hors ligne réessaie pendant une heure.
let sendingQueue = false; // un envoi lent dure parfois plus de 20 s : sans ça, le message partirait deux fois
setInterval(async () => {
  const due = (data.msgQueue || []).filter(x => x.at <= Date.now());
  if (!due.length || sendingQueue) return;
  sendingQueue = true;
  for (const q of due) {
    const s = (data.subs || []).find(x => x.id === q.subId);
    const r = s ? await deliver(s, q.msg).catch(() => ({ ok: false })) : { ok: false };
    if (r.ok || Date.now() - q.at > 3600_000) data.msgQueue = data.msgQueue.filter(x => x.id !== q.id);
  }
  sendingQueue = false;
  save();
}, 20_000).unref?.();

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
  return { ...view, servers, errors, invite, ownerView: Boolean(isOwnerView), guildSettings: botsettings.hasGuildSettings(s), stats: !botsettings.BLOCKED.has(s.product), botSettings: botsettings.hasBotSettings(s) };
}

const pictureOf = user => (typeof user?.displayAvatarURL === 'function' ? user.displayAvatarURL({ extension: 'png', size: 128 }) : null);
const guildIcon = g => (typeof g?.iconURL === 'function' ? g.iconURL({ size: 64 }) : null);
const FACES = 5; // photos de bots montrées par serveur

// Photos des produits sur la page d'accueil publique : seulement celles des bots des owners,
// jamais celle du bot d'un client.
let pictures = { at: 0, map: {} };
function productPictures() {
  if (Date.now() - pictures.at < 15000) return pictures.map;
  const out = {};
  for (const s of data.subs || []) {
    if (out[s.product] || !isOwnerId(String(s.ownerId))) continue;
    const url = pictureOf(runner.get(s.id)?.user) || s.avatar;
    // Le logo gris de Discord n'est pas une photo de produit.
    if (url && !url.includes('/embed/avatars/')) out[s.product] = url;
  }
  pictures = { at: Date.now(), map: out };
  return out;
}

function serversPayload(uid, isOwner) {
  if (isOwner) {
    const { botCount, personalBots, items } = blacklist.guildGroups({ extraClients: clientRef ? [clientRef] : [] });
    const subOf = new Map((data.subs || []).map(s => [runner.get(s.id), s]).filter(([c]) => c));
    const face = g => {
      const s = subOf.get(g.client);
      return { id: s?.id || null, product: s?.product || 'Manager', avatar: pictureOf(g.client?.user) };
    };
    const servers = items.map(entry => ({
      id: entry.id,
      name: entry.name,
      members: entry.copies.reduce((m, g) => Math.max(m, Number(g.memberCount) || 0), 0),
      bots: entry.copies.length,
      icon: guildIcon(entry.copies[0]),
      who: entry.copies.slice(0, FACES).map(face),
      whoTotal: entry.copies.length,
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
        entry = { id: g.id, name: g.name || String(g.id), members: 0, icon: guildIcon(g), bots: [], who: [], whoTotal: 0 };
        map.set(g.id, entry);
      }
      entry.members = Math.max(entry.members, Number(g.memberCount) || 0);
      entry.bots.push({ id: s.id, name: s.name || s.product || `Bot n°${s.id}`, product: s.product });
      entry.whoTotal++;
      if (entry.who.length < FACES) entry.who.push({ id: s.id, product: s.product, avatar: pictureOf(c.user) });
    }
  }
  const servers = [...map.values()].sort((a, b) => b.members - a.members || String(a.name).localeCompare(String(b.name), 'fr'));
  return { scope: 'client', botCount, personalBots: 0, servers };
}

function errorsPayload(uid, isOwner, botFilter = '') {
  const subs = Array.isArray(data.subs) ? data.subs : [];
  const allowed = isOwner ? null : new Set(visibleSubs(uid, false).map(s => Number(s.id)));
  const raw = String(botFilter ?? '').trim();
  const filterId = /^\d+$/.test(raw) ? Number(raw) : null;
  const managerOnly = raw === 'manager' && isOwner;
  const items = errorlog.recent(200).filter(e => {
    if (!isOwner && !(e.subId != null && allowed.has(Number(e.subId)))) return false;
    if (managerOnly) return e.subId == null;
    if (filterId !== null) return Number(e.subId) === filterId;
    return true;
  });
  return {
    scope: isOwner ? 'owner' : 'client',
    total: items.length,
    filter: managerOnly ? 'manager' : (filterId !== null ? String(filterId) : ''),
    errors: items.slice(0, 80).map(e => ({
      at: e.at, subId: e.subId, product: e.product || 'Manager', name: e.name || null,
      source: e.source || '', message: e.message || '', stack: e.stack || '',
    })),
  };
}

// Page publique « Tout marche ? » : un résumé par type de bot, sans nom, sans identifiant, sans serveur.
function statusPage() {
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const groups = {};
  for (const s of data.subs) {
    if (s.expired || s.suspended || !s.token) continue;
    const v = botView(s);
    const g = (groups[s.product] ??= { up: 0, all: 0 });
    g.all++;
    if (v.state === 'online' || v.state === 'starting') g.up++;
  }
  const rows = Object.entries(groups).sort(([a], [b]) => a.localeCompare(b, 'fr'));
  const bad = rows.filter(([, g]) => g.up < g.all).length;
  const head = !rows.length ? 'Aucun bot en service pour l’instant.' : bad ? 'Certains bots ont un souci, on s’en occupe.' : 'Tout marche ✨';
  const list = rows.map(([n, g]) => `<li><span>${esc(n)}</span><b class="${g.up === g.all ? 'ok' : 'ko'}">${g.up === g.all ? 'En ligne' : `${g.up} sur ${g.all}`}</b></li>`).join('');
  const at = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="60"><title>Glow Bots · Tout marche ?</title>
<style>body{margin:0;font:16px system-ui,sans-serif;background:#0e0d1a;color:#f2efff;display:grid;place-items:center;min-height:100vh}main{width:min(92vw,520px)}h1{font-size:28px;margin:0 0 6px}p{color:#b9b3d9;margin:0 0 22px}ul{list-style:none;padding:0;margin:0;background:#1a1830;border:2px solid #2c2950;border-radius:18px}li{display:flex;justify-content:space-between;padding:14px 18px;border-top:1px solid #2c2950}li:first-child{border-top:0}.ok{color:#5ce68c}.ko{color:#ffb040}small{display:block;margin-top:14px;color:#8d87b3}</style></head>
<body><main><h1>${esc(head)}</h1><p>L’état des bots Glow Bots, mis à jour chaque minute.</p><ul>${list}</ul><small>Vérifié le ${esc(at)}</small></main></body></html>`;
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
      id: v.id, product: v.product, name: v.name, avatar: v.avatar, remainingMs: v.remainingMs, expiresAt: v.expiresAt, state: v.state, ownerId: v.ownerId,
    })),
    expiringTotal: expiring.length,
    pictures: productPictures(),
    products,
  };
  if (isOwner) {
    const subs = Array.isArray(data.subs) ? data.subs : [];
    const owners = new Set(subs.map(s => String(s.ownerId)));
    out.clients = owners.size;
    out.errors24h = errorlog.recent(200).filter(e => Number(e.at) >= now - 86400000).length;
    const groups = blacklist.guildGroups({ extraClients: clientRef ? [clientRef] : [] });
    out.servers = { count: groups.items.length, botCount: groups.botCount, personalBots: groups.personalBots };
    out.maintenance = {
      enabled: Boolean(data.maintenance?.enabled),
      message: data.maintenance?.message || '',
      since: data.maintenance?.since || null,
    };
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

// Qui est sur le site ou l'appli en ce moment. Le nom d'un bot n'apparaît que si la personne peut le gérer.
async function livePayload() {
  const out = live.payload((id, uid) => {
    const sub = findBot(id);
    return sub && (isOwnerId(uid) || String(sub.ownerId) === uid) ? sub.name || sub.product : null;
  });
  const fill = async p => {
    const u = await publicUser(p.id);
    return { ...p, name: u.globalName || u.username || p.id, username: u.username, avatar: u.avatar, owner: isOwnerId(p.id), bots: (data.subs || []).filter(s => String(s.ownerId) === p.id).length };
  };
  return { ...out, online: await Promise.all(out.online.map(fill)), gone: await Promise.all(out.gone.map(fill)) };
}

async function statePayload(req) {
  const s = settings();
  const info = configInfo(s);
  const uid = currentUid(req);
  let user = null;
  if (uid) {
    const pub = await publicUser(uid);
    const realOwner = isOwnerId(uid);
    const owner = realOwner && !clientView(req);
    user = { ...pub, isOwner: owner, realOwner, clientMode: realOwner && !owner, role: owner ? 'owner' : 'client', files: filesEnabled() && (owner || (!realOwner && team.rightsOf(uid).includes('files'))), folders: realOwner ? [] : team.foldersOf(uid), team: realOwner ? [] : team.rightsOf(uid) };
  }
  return {
    brand: s.brand,
    shop: { ...require('./shop').shopCatalog(), avatars: productPictures() },
    brandAvatar: pictureOf(clientRef?.user),
    banner: await require('./banner').url(clientRef),
    serverIcon: require('./banner').icon(),
    configured: info.ok,
    app: 1, // version de l'API que lit l'appli Windows
    info: { appId: info.appId, mode: info.mode, auth: info.auth, redirectUri: info.redirectUri, missing: info.missing },
    user,
  };
}

// ------------------------------- lecture du corps / routage -------------------------------

const BODY_MAX = 131072;
const BODY_MAX_IMAGES = 6 * 1024 * 1024; // photo et bannière d'un bot, envoyées par le navigateur

function readJson(req, max = BODY_MAX) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > max) {
        // La suite est lue sans être gardée, pour que le navigateur reçoive la réponse ; très gros, on coupe.
        chunks.length = 0;
        reject(httpError(413, 'Corps trop volumineux.'));
        if (size > max * 4) try { req.destroy(); } catch {}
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

const alertTests = new Map();
async function handle(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/auth/login') return handleLogin(req, res, url);
  if (method === 'GET' && pathname === '/auth/callback') return await handleCallback(req, res, url);
  if (method === 'GET' && pathname === '/auth/logout') {
    clearCookie(res, 'gp_session');
    clearCookie(res, 'gp_view');
    return redirect(res, '/');
  }
  if (method === 'GET' && (pathname === '/statut' || pathname === '/status')) return html(res, 200, statusPage());
  if (method === 'GET' && extraRoutes.has(pathname)) return await extraRoutes.get(pathname)(req, res, url);
  if (!pathname.startsWith('/api/')) {
    if (method === 'GET') return serveStatic(res, pathname);
    return json(res, 405, { error: 'Méthode non autorisée.' });
  }
  if (method === 'GET' && pathname === '/api/state') return json(res, 200, await statePayload(req));
  if (method === 'POST' && pathname === '/api/app/session') {
    const session = appSession(await readJson(req, 4096));
    return session ? json(res, 200, session) : json(res, 400, { error: 'Connexion expirée, recommence.' });
  }
  // Connexion de l'appli iOS : Discord directement, relais GitHub, puis échange du code ici.
  if (method === 'POST' && pathname === '/api/app/discord') return await appDiscordSession(req, res);
  // Sans connexion : l'appli se met à jour même quand la session est finie. L'installateur ne contient aucun secret.
  if (method === 'GET' && (pathname === '/api/app/version' || pathname === '/api/app/installer')) {
    const last = await require('./appupdate').latest();
    if (!last) return json(res, 404, { error: 'Aucune version de l’appli disponible.' });
    if (pathname === '/api/app/version') return json(res, 200, last.info);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="Installer Glow Bots.exe"', 'Content-Length': last.bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end(last.bytes);
  }
  // L'appli iOS : version et IPA non signé, publiés par GitHub Actions dans la branche ios-build.
  if (method === 'GET' && (pathname === '/api/app/ios/version' || pathname === '/api/app/ios/ipa')) {
    const last = await require('./iosupdate').latest();
    if (!last) return json(res, 404, { error: 'Aucune version de l’appli iOS disponible.' });
    if (pathname === '/api/app/ios/version') return json(res, 200, last.info);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="GlowBots.ipa"', 'Content-Length': last.bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end(last.bytes);
  }

  const uid = currentUid(req);
  if (method === 'POST' && pathname === '/api/ping') {
    live.ping(uid, Boolean(appToken(req)), await readJson(req, 1024));
    return json(res, 200, { ok: true });
  }
  if (!uid) return json(res, 401, { error: 'Connexion requise.' });
  let isOwner = effectiveOwner(req, uid);
  // Un membre de l'équipe agit comme un owner, seulement sur les pages de ses droits.
  const asTeam = !isOwner && !isOwnerId(uid) && team.rightsOf(uid).includes(team.rightFor(pathname));
  if (asTeam) isOwner = true;
  if (method === 'GET' && pathname === '/api/team') {
    if (!isOwner || asTeam) return json(res, 403, { error: 'Réservé aux owners.' });
    const members = await Promise.all(team.list().map(async m => { const p = await publicUser(m.id); return { ...m, name: p?.globalName || p?.username || m.name }; }));
    return json(res, 200, { rights: team.RIGHTS, folders: team.botFolders(), members });
  }

  if (method === 'GET' && pathname === '/api/bots') {
    const list = sortViews(visibleSubs(uid, isOwner).map(s => botView(s, { owner: isOwner })));
    return json(res, 200, { scope: isOwner ? 'owner' : 'client', bots: list });
  }
  if (method === 'GET' && pathname === '/api/overview') return json(res, 200, overviewPayload(uid, isOwner));
  if (method === 'GET' && pathname === '/api/servers') return json(res, 200, serversPayload(uid, isOwner));
  if (method === 'GET' && pathname === '/api/errors') return json(res, 200, errorsPayload(uid, isOwner, url.searchParams.get('bot') || ''));
  // L'appli Windows, toutes les 30 secondes : assez pour ses alertes, son menu et l'île.
  if (method === 'GET' && pathname === '/api/app/pulse') {
    const bots = visibleSubs(uid, isOwner).filter(s => !botsettings.BLOCKED.has(s.product)).map(s => botView(s))
      .map(v => ({ id: v.id, name: v.name || v.product, state: v.state, expiresAt: v.expiresAt }));
    return json(res, 200, { bots, owner: isOwner });
  }
  if (method === 'GET' && pathname === '/api/sales') {
    if (!isOwner) return json(res, 403, { error: 'Réservé aux owners.' });
    return json(res, 200, require('./sales').payload(knownUser));
  }
  if (method === 'GET' && pathname === '/api/monitor') return json(res, 200, require('./monitor').payload(uid, isOwner));
  if (method === 'GET' && pathname === '/api/live') {
    if (!isOwner) return json(res, 403, { error: 'Réservé aux owners.' });
    return json(res, 200, await livePayload());
  }
  if (method === 'GET' && pathname === '/api/audit') return json(res, 200, auditPayload(uid, isOwner));
  if (method === 'GET' && pathname === '/api/tickets') {
    if (!isOwner) return json(res, 403, { error: 'Réservé aux owners.' });
    const id = url.searchParams.get('id');
    if (id) { const r = await ptickets.messages(clientRef, id); return json(res, r.ok ? 200 : 404, r); }
    return json(res, 200, { tickets: ptickets.list(clientRef) });
  }
  if (method === 'GET' && pathname === '/api/blacklist') {
    if (!isOwner) return json(res, 403, { error: 'Réservé aux owners.' });
    return json(res, 200, blacklistPayload());
  }

  const readBody = async (max) => {
    try {
      return { body: await readJson(req, max) };
    } catch (e) {
      json(res, e.status || 400, { ok: false, error: e.message });
      return null;
    }
  };
  if (method === 'POST' && pathname === '/api/logout-all') {
    revokeAll(String(uid));
    logAudit(await actorOf(uid), 'logout_all', 'Déconnexion de tous les appareils');
    clearCookie(res, 'gp_session');
    return json(res, 200, { ok: true, message: 'Tous tes appareils sont déconnectés.' });
  }
  if (method === 'POST' && pathname === '/api/view') {
    if (!isOwnerId(uid)) return json(res, 403, { ok: false, error: 'Réservé aux owners.' });
    const parsed = await readBody();
    if (!parsed) return;
    const mode = parsed.body.mode === 'client' ? 'client' : 'owner';
    if (mode === 'client') setCookie(res, 'gp_view', 'client', 30 * 24 * 3600);
    else clearCookie(res, 'gp_view');
    return json(res, 200, { ok: true, mode, message: mode === 'client' ? 'Mode client activé : tu ne vois plus que tes bots.' : 'Retour en mode owner.' });
  }
  const OWNER_ONLY = new Set(['/api/tickets/reply', '/api/tickets/close', '/api/refund', '/api/maintenance', '/api/errors/clear', '/api/blacklist', '/api/blacklist/remove']);
  if (method === 'POST' && OWNER_ONLY.has(pathname) && !isOwner) return json(res, 403, { ok: false, error: 'Action réservée aux owners.' });

  // Modèles de messages (par personne) et messages programmés.
  if (pathname === '/api/messages') {
    if (method === 'GET') {
      const mine = (data.msgTemplates || {})[uid] || [];
      const subsOk = new Set((data.subs || []).filter(s => isOwner || canSee(s, uid)).map(s => s.id));
      const queue = (data.msgQueue || []).filter(q => subsOk.has(q.subId)).sort((a, b) => a.at - b.at).map(q => ({ id: q.id, subId: q.subId, at: q.at, channelName: q.channelName, title: q.msg.title || q.msg.text.slice(0, 60) }));
      return json(res, 200, { templates: mine, queue });
    }
    if (method === 'POST') {
      const parsed = await readBody(); if (!parsed) return;
      const b = parsed.body || {};
      data.msgTemplates ||= {};
      const list = (data.msgTemplates[uid] ||= []);
      if (b.action === 'save') {
        const name = String(b.name || '').trim().slice(0, 60);
        if (!name) return json(res, 400, { ok: false, error: 'Donne un nom au modèle.' });
        const { m, error } = checkMsg({ ...b.msg, guild: 'x', channel: 'x' });
        if (error) return json(res, 400, { ok: false, error });
        delete m.guild; delete m.channel;
        const k = list.findIndex(x => x.name === name);
        if (k >= 0) list[k] = { name, msg: m }; else { if (list.length >= 20) return json(res, 400, { ok: false, error: '20 modèles maximum.' }); list.push({ name, msg: m }); }
        save(); return json(res, 200, { ok: true, message: 'Modèle enregistré.', templates: list });
      }
      if (b.action === 'delete') { data.msgTemplates[uid] = list.filter(x => x.name !== b.name); save(); return json(res, 200, { ok: true, message: 'Modèle supprimé.', templates: data.msgTemplates[uid] }); }
      if (b.action === 'cancel') {
        const q = (data.msgQueue || []).find(x => x.id === b.id);
        const s = q && (data.subs || []).find(x => x.id === q.subId);
        if (!q || !s || !(isOwner || canSee(s, uid))) return json(res, 404, { ok: false, error: 'Message introuvable.' });
        data.msgQueue = data.msgQueue.filter(x => x.id !== b.id); save();
        return json(res, 200, { ok: true, message: 'Envoi annulé.' });
      }
      return json(res, 400, { ok: false, error: 'Action inconnue.' });
    }
  }
  if (method === 'POST' && pathname === '/api/team') {
    if (!isOwner || asTeam) return json(res, 403, { ok: false, error: 'Réservé aux owners.' });
    const parsed = await readBody();
    if (!parsed) return;
    const body = parsed.body;
    const id = String(body?.userId || '').trim();
    if (isOwnerId(id)) return json(res, 400, { ok: false, error: 'Cette personne est déjà owner.' });
    const pub = /^\d{17,20}$/.test(id) ? await publicUser(id) : null;
    const actor = await actorOf(uid);
    const r = team.setMember(id, body?.rights, pub?.globalName || pub?.username, actor, body?.folders);
    if (r.ok) logAudit(actor, 'team', `Équipe : ${pub?.username || id} → ${(body?.rights || []).join(', ') || 'retiré'}${body?.folders?.length && body?.rights?.includes('files') ? ` (dossiers : ${body.folders.join(', ')})` : ''}`);
    return json(res, r.ok ? 200 : 400, r);
  }
  if (method === 'POST' && pathname === '/api/bulk') {
    const parsed = await readBody();
    if (!parsed) return;
    const result = await actBulk(uid, isOwner, String(parsed.body.action || ''), await actorOf(uid));
    return json(res, result.ok ? 200 : 400, result);
  }
  if (method === 'POST' && pathname === '/api/refund') {
    const parsed = await readBody();
    if (!parsed) return;
    const r = await actRefund(parsed.body, await actorOf(uid));
    return json(res, r.ok ? 200 : 400, r);
  }
  if (method === 'POST' && pathname === '/api/maintenance') {
    const parsed = await readBody();
    if (!parsed) return;
    return json(res, 200, actMaintenance(parsed.body, await actorOf(uid)));
  }
  if (method === 'POST' && (pathname === '/api/tickets/reply' || pathname === '/api/tickets/close')) {
    const parsed = await readBody();
    if (!parsed) return;
    const actor = await actorOf(uid);
    const cid = String(parsed.body.id || '');
    const r = pathname.endsWith('reply') ? await ptickets.reply(clientRef, cid, parsed.body.text, actor) : await ptickets.close(clientRef, cid, actor);
    if (r.ok) logAudit(actor, pathname.endsWith('reply') ? 'ticket_reply' : 'ticket_close', `Ticket ${cid}`);
    return json(res, r.ok ? 200 : 400, r);
  }
  if (method === 'POST' && pathname === '/api/errors/clear') {
    errorlog.clear?.();
    logAudit(await actorOf(uid), 'errors_clear', 'Journal des erreurs vidé');
    return json(res, 200, { ok: true, message: 'Journal des erreurs vidé.' });
  }
  if (method === 'POST' && pathname === '/api/blacklist') {
    const parsed = await readBody();
    if (!parsed) return;
    const result = await actBlacklistAdd(parsed.body.userId, parsed.body.reason, await actorOf(uid));
    return json(res, result.ok ? 200 : 400, result);
  }
  if (method === 'POST' && pathname === '/api/blacklist/remove') {
    const parsed = await readBody();
    if (!parsed) return;
    const result = await actBlacklistRemove(parsed.body.userId, await actorOf(uid));
    return json(res, result.ok ? 200 : 400, result);
  }

  // Fichiers du dépôt GitHub (owners). « webPanel.files: false » dans config.js coupe la page.
  if (pathname === '/api/files') {
    // Membre de l'équipe avec le droit Fichiers : seulement les dossiers de bots qu'un owner lui a confiés.
    const scoped = !isOwner && !isOwnerId(uid) && team.rightsOf(uid).includes('files');
    if (!isOwner && !scoped) return json(res, 403, { error: 'Réservé aux owners.' });
    if (!filesEnabled()) return json(res, 403, { error: 'La page Fichiers est coupée dans config.js.' });
    const repofiles = require('./repofiles');
    const denied = () => json(res, 403, { error: 'Tu peux seulement modifier les dossiers de bots qu’un owner t’a confiés.' });
    try {
      if (scoped) {
        if (method === 'GET' && url.searchParams.has('history')) return json(res, 200, { commits: [] });
        if (method === 'GET' && url.searchParams.has('path')) {
          if (!team.folderOk(uid, url.searchParams.get('path'))) return denied();
        } else if (method === 'GET') {
          const all = await repofiles.list();
          return json(res, 200, { ...all, scoped: team.foldersOf(uid).map(f => `bots/${f}/`), files: all.files.filter(f => team.folderOk(uid, f.path)) });
        }
      }
      if (method === 'GET' && url.searchParams.has('history')) return json(res, 200, await repofiles.history());
      if (method === 'GET') return json(res, 200, url.searchParams.has('path') ? await repofiles.read(url.searchParams.get('path')) : await repofiles.list());
      if (method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
      if (!/^application\/json/i.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'Format refusé.' });
      const parsed = await readBody(Math.ceil(repofiles.MAX_SEND * 1.4));
      if (!parsed) return;
      if (scoped) {
        if (parsed.body.undo) return json(res, 403, { error: 'Annuler un enregistrement est réservé aux owners.' });
        const ch = Array.isArray(parsed.body.changes) ? parsed.body.changes : [];
        if (ch.some(c => !team.folderOk(uid, c?.path) || ((c?.op === 'move' || c?.op === 'copy') && !team.folderOk(uid, c?.to)))) return denied();
        // Pas de suppression du dossier entier du bot.
        if (ch.some(c => c?.op !== 'write' && team.foldersOf(uid).some(f => String(c.path).trim().replace(/^\/+|\/+$/g, '') === `bots/${f}`))) return denied();
      }
      const result = parsed.body.undo ? await repofiles.undo(parsed.body.undo) : await repofiles.commit(parsed.body.changes, parsed.body.message);
      if (!result.unchanged) logAudit(await actorOf(uid), 'files', `GitHub : ${result.title}`);
      return json(res, 200, result);
    } catch (e) {
      if (!e.status) throw e;
      return json(res, e.status, { error: e.message });
    }
  }

  // Alertes en message privé : chacun règle les siennes.
  if (pathname === '/api/alerts') {
    const alerts = require('./alerts');
    if (method === 'GET') return json(res, 200, alerts.prefs(uid));
    if (method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
    const parsed = await readBody();
    if (!parsed) return;
    if (parsed.body.test !== true) return json(res, 200, { ok: true, message: 'Alertes enregistrées.', prefs: alerts.setPrefs(uid, parsed.body) });
    if (Date.now() - (alertTests.get(uid) || 0) < 30000) return json(res, 429, { error: 'Attends 30 secondes avant un nouvel essai.' });
    alertTests.set(uid, Date.now());
    try { await alerts.test(clientRef, uid); return json(res, 200, { ok: true, message: 'Message envoyé : regarde ton téléphone.' }); }
    catch (e) { return json(res, 400, { error: e.code === 50007 ? 'Discord refuse le message : ouvre tes messages privés aux membres d’un serveur où se trouve le bot.' : `Envoi impossible : ${e.message}` }); }
  }

  // Sauvegardes (owners).
  if (pathname === '/api/manager/backups') {
    if (!isOwner) return json(res, 403, { error: 'Réservé aux owners.' });
    const backups = require('./backups');
    try {
      if (method === 'GET') return json(res, 200, url.searchParams.has('name') ? { bots: await backups.bots(url.searchParams.get('name')) } : backups.payload());
      if (method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
      const parsed = await readBody();
      if (!parsed) return;
      const { action, name, bot, confirm } = parsed.body;
      let message = '';
      if (action === 'make') { const made = await backups.make(); message = `Sauvegarde faite : ${made.files} fichiers.`; }
      else if (action === 'settings') { backups.configure(parsed.body); message = 'Réglages enregistrés.'; }
      else if (action === 'send') { await backups.send(clientRef, uid, name); message = 'Envoyée en message privé sur Discord.'; }
      else if (action === 'delete' && confirm === true) { backups.remove(name); message = 'Sauvegarde supprimée.'; }
      else if (action === 'restore' && confirm === true) { await backups.restore(name, bot); message = 'Le manager redémarre avec cette sauvegarde. Il revient dans une minute environ.'; }
      else return json(res, 400, { error: 'Action inconnue.' });
      if (action !== 'send') logAudit(await actorOf(uid), 'manager', `Sauvegardes : ${{ make: 'nouvelle sauvegarde', settings: 'réglages changés', delete: `${name} supprimée`, restore: `${name} remise${bot ? ` pour le bot n°${bot}` : ''}` }[action]}`);
      else logAudit(await actorOf(uid), 'manager', `Sauvegardes : ${name} envoyée en message privé`);
      return json(res, 200, { ok: true, message, backups: backups.payload() });
    } catch (e) {
      if (!e.status) console.error('[panel] sauvegardes :', e);
      return json(res, e.status || 500, { error: e.status ? e.message : 'La sauvegarde a échoué. Regarde la console.' });
    }
  }

  // Réglages du manager lui-même et redémarrage (owners).
  if (pathname === '/api/manager' || pathname === '/api/manager/restart' || pathname === '/api/manager/ia') {
    if (!isOwner) return json(res, 403, { error: 'Réservé aux owners.' });
    const panel = require('./managerpanel');
    const view = () => ({ ...panel.settings(clientRef), about: { tag: clientRef?.user?.tag || null, avatar: pictureOf(clientRef?.user), ...readSync(), uptime: process.uptime() * 1000, node: process.version, canRestart: panel.canRestart(), ia: require('./ia').ready() } });
    try {
      if (method === 'GET' && pathname === '/api/manager') return json(res, 200, view());
      if (method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
      const parsed = await readBody();
      if (!parsed) return;
      if (pathname === '/api/manager/restart') {
        if (parsed.body.confirm !== true) return json(res, 400, { error: 'Confirmation requise.' });
        panel.restart();
        logAudit(await actorOf(uid), 'manager', 'Manager redémarré depuis le site');
        return json(res, 200, { ok: true, message: 'Le manager redémarre. Il revient dans une minute environ.' });
      }
      // Vérifie que l'IA réglée répond, comme /ia. La clé ne sort jamais d'ici.
      if (pathname === '/api/manager/ia') {
        const ia = require('./ia');
        if (!ia.ready()) return json(res, 400, { error: 'Aucune IA n’est réglée, ou elle est éteinte.' });
        try { const r = await ia.test(); return json(res, 200, { ok: true, message: `L’IA répond bien : ${r.model}, en ${(r.ms / 1000).toFixed(1).replace('.', ',')} s.` }); } catch (e) {
          if (!e.ia) throw e;
          return json(res, 502, { error: e.message });
        }
      }
      const { changed, restart } = panel.apply(clientRef, parsed.body, uid);
      if (changed.length) logAudit(await actorOf(uid), 'manager', `Manager : ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? '…' : ''}`);
      return json(res, 200, { ok: true, message: !changed.length ? 'Aucun changement.' : restart ? 'Enregistré. Redémarre le manager pour tout appliquer.' : 'Enregistré et appliqué.', settings: view() });
    } catch (e) {
      if (!e.status) console.error('[panel] manager :', e);
      return json(res, e.status || 500, { error: e.status ? e.message : 'Erreur interne.' });
    }
  }

  // Débogage d'un bot (owners).
  const dm = /^\/api\/bots\/(\d+)\/debug$/.exec(pathname);
  if (dm) {
    if (!isOwner || asTeam) return json(res, 403, { error: 'Réservé aux owners.' });
    const sub = findBot(dm[1]);
    if (!sub) return json(res, 404, { error: 'Bot introuvable.' });
    const debug = require('./botdebug');
    try {
      if (method === 'GET') return json(res, 200, url.searchParams.has('file') ? debug.readFile(sub, runner, url.searchParams.get('file')) : debug.payload(sub, runner));
      if (method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
      const parsed = await readBody(1024 * 1024);
      if (!parsed) return;
      const message = await debug.run(sub, runner, parsed.body);
      logAudit(await actorOf(uid), 'debug', `Débogage du bot n°${sub.id} : ${message}`, targetOf(sub));
      return json(res, 200, { ok: true, message });
    } catch (e) {
      if (!e.status) console.error('[panel] débogage :', e);
      return json(res, e.status || 500, { error: e.status ? e.message : 'Erreur interne.' });
    }
  }

  // Bouton d'une section de réglages (ex. envoyer le panneau de tickets).
  const am = /^\/api\/bots\/(\d+)\/guilds\/(\d{15,22})\/action$/.exec(pathname);
  if (am) {
    const sub = findBot(am[1]);
    if (!sub) return json(res, 404, { error: 'Bot introuvable.' });
    if (!isOwner && !canSee(sub, uid)) return json(res, 403, { error: 'Accès refusé.' });
    if (method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
    const parsed = await readBody();
    if (!parsed) return;
    try {
      const { guild, message } = await botsettings.runGuildAction(sub, runner, am[2], parsed.body.action);
      logAudit(await actorOf(uid), 'bot_settings', `${sub.product} · ${guild.name} : ${message}`, targetOf(sub));
      return json(res, 200, { ok: true, message });
    } catch (e) {
      if (!e.status) console.error('[panel] action :', e);
      return json(res, e.status || 500, { ok: false, error: e.status ? e.message : 'Erreur interne.' });
    }
  }

  // Mesures en direct d'un bot (latence, événements, membres…).
  const pm = /^\/api\/bots\/(\d+)\/perf$/.exec(pathname);
  if (pm) {
    const sub = findBot(pm[1]);
    if (!sub) return json(res, 404, { error: 'Bot introuvable.' });
    if (!isOwner && !canSee(sub, uid)) return json(res, 403, { error: 'Accès refusé.' });
    if (method !== 'GET') return json(res, 405, { error: 'Méthode non autorisée.' });
    return json(res, 200, require('./monitor').botPerf(sub.id));
  }

  // Statistiques d'un serveur (arrivées, départs, messages, sanctions) : GET ?days=7|30.
  const stm = /^\/api\/bots\/(\d+)\/guilds\/(\d{15,22})\/stats$/.exec(pathname);
  if (stm) {
    const sub = findBot(stm[1]);
    if (!sub) return json(res, 404, { error: 'Bot introuvable.' });
    if (!isOwner && !canSee(sub, uid)) return json(res, 403, { error: 'Accès refusé.' });
    if (botsettings.BLOCKED.has(sub.product)) return json(res, 400, { error: 'Pas de statistiques pour ce bot.' });
    if (method !== 'GET') return json(res, 405, { error: 'Méthode non autorisée.' });
    const bot = runner.get(sub.id);
    const guild = bot?.guilds?.cache?.get(stm[2]);
    const days = url.searchParams.get('days') === '30' ? 30 : 7;
    // Compteurs que ce bot ne peut pas voir faute d'intent (ex. Coin n'a pas GuildMembers) : affichés comme indisponibles.
    const has = name => { try { return Boolean(bot?.options?.intents?.has?.(name)); } catch { return false; } };
    const unavailable = [];
    if (bot) {
      if (!has('GuildMembers')) unavailable.push('joins', 'leaves', 'timeouts');
      if (!has('GuildMessages')) unavailable.push('messages');
      if (!has('GuildModeration')) unavailable.push('bans', 'kicks');
    }
    return json(res, 200, { guild: { id: stm[2], name: guild?.name || null, members: guild?.memberCount ?? null }, period: days, unavailable, ...guildstats.series(sub.id, stm[2], days), commands: (() => { try { return bot?.cmdStats?.(stm[2], days) || null; } catch { return null; } })() });
  }

  // Réglages génériques : du bot entier (/settings) ou d'un serveur (/guilds/<id>/settings).
  const sm = /^\/api\/bots\/(\d+)(?:\/guilds\/(\d{15,22}))?\/settings$/.exec(pathname);
  if (sm) {
    const sub = findBot(sm[1]);
    if (!sub) return json(res, 404, { error: 'Bot introuvable.' });
    if (!isOwner && !canSee(sub, uid)) return json(res, 403, { error: 'Accès refusé.' });
    const gid = sm[2];
    const read = () => (gid ? botsettings.getGuildSettings(sub, runner, gid) : botsettings.getBotSettings(sub, runner, isOwner && !asTeam));
    try {
      if (method === 'GET') return json(res, 200, await read());
      if (method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
      const parsed = await readBody(gid ? undefined : BODY_MAX_IMAGES);
      if (!parsed) return;
      let message = 'Réglages enregistrés.';
      if (gid) {
        const { guild, changed } = await botsettings.applyGuildSettings(sub, runner, gid, parsed.body);
        if (!changed.length) message = 'Aucun changement.';
        else logAudit(await actorOf(uid), 'bot_settings', `${sub.product} · ${guild.name} : ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? '…' : ''}`, targetOf(sub));
      } else {
        const { changed, restart } = await botsettings.applyBotSettings(sub, runner, isOwner && !asTeam, parsed.body);
        if (!changed.length) message = 'Aucun changement.';
        else {
          logAudit(await actorOf(uid), 'bot_settings', `${sub.product} : ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? '…' : ''}`, targetOf(sub));
          if (restart && runner.isRunning(sub.id)) message = 'Réglages enregistrés. Redémarre le bot pour tout appliquer.';
        }
      }
      return json(res, 200, { ok: true, message, settings: await read() });
    } catch (e) {
      if (!e.status) console.error('[panel] réglages :', e);
      return json(res, e.status || 500, { ok: false, error: e.status ? e.message : 'Erreur interne.' });
    }
  }

  const m = /^\/api\/bots\/(\d+)(?:\/([a-z]+))?$/.exec(pathname);
  if (m) {
    const sub = findBot(m[1]);
    if (!sub) return json(res, 404, { error: 'Bot introuvable.' });
    if (!isOwner && !canSee(sub, uid)) return json(res, 403, { error: 'Accès refusé.' });
    if (method === 'GET' && m[2] === 'channels') {
      const c = runner.get(sub.id), g = c?.guilds?.cache?.get(String(url.searchParams.get('guild') || ''));
      if (!g) return json(res, 404, { error: 'Serveur introuvable (le bot doit être en ligne).' });
      const list = [...g.channels.cache.values()].filter(ch => ch.isTextBased?.() && !ch.isThread?.() && ch.type !== 2)
        .sort((a, b) => (a.rawPosition || 0) - (b.rawPosition || 0)).map(ch => ({ id: ch.id, name: ch.name }));
      return json(res, 200, { channels: list });
    }
    if (method === 'GET' && !m[2]) {
      const d = await botDetail(sub, isOwner);
      // Ce code donne le bot à celui qui l'utilise (/recupbot) : seulement pour son propriétaire et les owners.
      if (String(sub.ownerId) !== String(uid) && (!isOwner || asTeam)) d.code = null;
      d.canShare = isOwner || String(sub.ownerId) === String(uid);
      d.sharedWithMe = !isOwner && isShared(sub, uid);
      if (d.canShare) d.shared = await Promise.all((sub.shared || []).map(async id => { const p = await publicUser(id); return { id, name: p?.globalName || p?.username || id }; }));
      return json(res, 200, d);
    }
    if (method === 'POST' && m[2]) {
      const parsed = await readBody();
      if (!parsed) return;
      const body = parsed.body;
      if ((['extend', 'suspend', 'unsuspend', 'delete'].includes(m[2]) && !isOwner) || (asTeam && ['extend', 'suspend', 'unsuspend', 'delete', 'token'].includes(m[2]))) {
        return json(res, 403, { ok: false, error: 'Action réservée aux owners.' });
      }
      if (!isOwner && isShared(sub, uid) && ['token', 'share'].includes(m[2])) {
        return json(res, 403, { ok: false, error: 'Seul le propriétaire du bot peut faire ça.' });
      }
      const actor = await actorOf(uid);
      let result;
      if (m[2] === 'share') { const r = await actShare(sub, body, actor); return json(res, r.ok ? 200 : 400, r); }
      if (m[2] === 'send') { const r = await actSend(sub, body, actor); return json(res, r.ok ? 200 : 400, r); }
      if (m[2] === 'start') result = await actStart(sub, actor);
      else if (m[2] === 'stop') result = actStop(sub, actor);
      else if (m[2] === 'restart') result = await actStart(sub, actor, 'restart');
      else if (m[2] === 'update') result = { ok: false, error: 'Le code des bots se met à jour seulement avec /sync.' };
      else if (m[2] === 'token') result = await actToken(sub, body.token, actor);
      else if (m[2] === 'status') result = actStatus(sub, body, actor);
      else if (m[2] === 'rename') result = actRename(sub, body.name, actor);
      else if (m[2] === 'extend') result = await actExtend(sub, body.days, actor);
      else if (m[2] === 'suspend') result = await actSuspend(sub, body.reason, actor);
      else if (m[2] === 'unsuspend') result = await actUnsuspend(sub, actor);
      else if (m[2] === 'delete') result = body.confirm === 'SUPPRIMER' ? await actDelete(sub, actor) : { ok: false, error: 'Confirmation requise.' };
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

// Photo des bots éteints : les autres l'enregistrent à leur démarrage.
// L'identifiant de l'application est la première partie du token, le reste n'est pas lu.
async function fillAvatars() {
  let changed = false;
  for (const s of data.subs || []) {
    if (runner.isRunning(s.id)) continue;
    let id = s.appId;
    if (!id && s.token) id = Buffer.from(String(s.token).split('.')[0], 'base64').toString('utf8');
    if (!/^\d{15,22}$/.test(String(id || ''))) continue;
    const u = await clientRef?.users?.fetch?.(String(id), { force: true }).catch(() => null);
    const url = u?.displayAvatarURL?.({ extension: 'png', size: 128 });
    if (url && url !== s.avatar) { s.avatar = url; changed = true; }
  }
  if (changed) save();
}

let avatarTimer = null;
function watchAvatars() {
  if (avatarTimer) return;
  const run = () => fillAvatars().catch(e => console.error('[web] photos des bots :', e.message));
  // Laisse d'abord les bots démarrer.
  setTimeout(run, 20000).unref?.();
  setTimeout(run, 180000).unref?.();
  avatarTimer = setInterval(run, 6 * 3600000);
  avatarTimer.unref?.();
}

async function start(client, options = {}) {
  clientRef = client || clientRef;
  const s = settings();
  if (!s.enabled) {
    console.log('[web] Panneau web désactivé (webPanel.enabled = false).');
    return null;
  }
  if (server) {
    // Le panneau démarre avant la connexion Discord : on revérifie la configuration une fois le client prêt.
    if (clientRef?.isReady?.() && !configInfo(settings()).ok) console.warn('[web] Connexion Discord non configurée : ajoute WEB_CLIENT_SECRET (ou webPanel.clientSecret) pour activer le bouton de connexion.');
    return serverInfo;
  }
  watchAvatars();

  const forced = Number.isInteger(options.port) ? options.port : null;
  const configured = forced !== null ? forced : (s.port || s.envPort || 0);
  const fixed = forced !== null || configured > 0;
  const base = forced !== null ? forced : (configured > 0 ? configured : DEFAULT_PORT);
  const candidates = [];
  if (fixed) candidates.push(base);
  else for (let i = 0; i < PORT_FALLBACKS; i++) candidates.push(base + i);
  if (base !== 0) candidates.push(0);

  const instance = http.createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (!sameOrigin(req)) return json(res, 403, { error: 'Requête venue d’un autre site : refusée.' });
    handle(req, res).catch(e => {
      console.error('[web]', e);
      if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Erreur interne du panneau.' });
      else try { res.end(); } catch {}
    });
  });
  instance.keepAliveTimeout = 65_000; instance.headersTimeout = 66_000; // une connexion sert à plusieurs demandes : l'appli et le site répondent plus vite
  instance.on('error', e => console.error('[web] serveur :', e.message));

  let lastError = null;
  for (const candidate of candidates) {
    try {
      const port = await listen(instance, candidate);
      server = instance;
      serverInfo = { port };
      publishRoutes();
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
      if (!info.ok && clientRef?.isReady?.()) console.warn('[web] Connexion Discord non configurée : ajoute WEB_CLIENT_SECRET (ou webPanel.clientSecret) pour activer le bouton de connexion.');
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
    if (globalThis.__glowPanelRoutes && serverInfo && globalThis.__glowPanelRoutes.port === serverInfo.port) globalThis.__glowPanelRoutes = null;
    serverInfo = null;
    try { srv.closeAllConnections?.(); } catch {}
    srv.close(() => resolve());
    setTimeout(resolve, 500);
  });
}

// Adresse(s) du panneau pour la commande /site du manager : URL publique configuree, sinon IP publique + port, sinon adresses locales.
async function siteInfo() {
  const s = settings();
  const info = { enabled: s.enabled, port: null, publicUrl: s.publicUrl || null, urls: [] };
  if (!s.enabled) return info;
  const port = (serverInfo && serverInfo.port) || s.port || s.envPort || DEFAULT_PORT;
  info.port = port;
  if (s.publicUrl) {
    info.urls.push(s.publicUrl);
    return info;
  }
  const ip = await detectPublicIp();
  if (ip) {
    // IP publique trouvee : une seule adresse (les IP locales 172.x/10.x ne servent a rien aux clients).
    info.urls.push(`http://${ip}:${port}`);
    return info;
  }
  // Secours : adresses locales uniquement si l'IP publique n'a pas pu etre detectee.
  for (const lan of localAddresses()) {
    const u = `http://${lan}:${port}`;
    if (!info.urls.includes(u)) info.urls.push(u);
  }
  if (!info.urls.length) info.urls.push(`http://<ip-de-l-hebergeur>:${port}`);
  return info;
}

module.exports = {
  start,
  stop,
  settings,
  siteInfo,
  configInfo,
  signSession,
  verifySession,
  logAudit,
  // exports utiles aux tests
  _test: { loadConfig, botView, overviewPayload, errorsPayload, auditPayload, blacklistPayload, listSubs: visibleSubs, handle, states, knownUsers, setOwnerOverride: fn => { ownerOverride = fn || null; } },
};
