const API = 'https://discord.com/api/v10';
const SCOPES = 'identify guilds.join';
// Relais HTTPS par defaut : page statique docs/oauth.html du depot (GitHub Pages).
// Discord redirige vers cette page HTTPS, qui renvoie ensuite le code vers le callback HTTP du bot.
const DEFAULT_RELAY_URL = 'https://nth-oficiell.github.io/glow-oauth/oauth.html';

const sleep = ms => new Promise(r => setTimeout(r, ms));
let ipCache = { ip: '', at: 0 };
const IP_TTL = 10 * 60 * 1000;

// L'application OAuth2 doit etre exactement celle du bot (son token).
function clientId(cfg, appId) {
  return appId || cfg.clientId || '';
}

// Vrai si l'URL est la page relais du depot (ou une copie sur GitHub Pages).
function isRelayPage(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    const d = new URL(DEFAULT_RELAY_URL);
    if (u.origin === d.origin && u.pathname === d.pathname) return true;
    return /\.github\.io$/i.test(u.hostname) && /\/oauth\.html$/i.test(u.pathname);
  } catch { return false; }
}

// Mode relais : relayUrl explicite, ou relais par defaut si redirectUri est vide.
// Si redirectUri contient l'URL du relais, le mode relais est aussi utilise (le state est ajoute).
// Si redirectUri est renseigne (ancienne configuration HTTPS), le mode direct est conserve.
function relayUrl(cfg) {
  const explicit = String(cfg.relayUrl || '').trim();
  if (explicit) return explicit;
  const redirect = String(cfg.redirectUri || '').trim();
  if (redirect && !isRelayPage(redirect)) return '';
  return redirect || DEFAULT_RELAY_URL;
}

function effectiveRedirectUri(cfg) {
  return relayUrl(cfg) || String(cfg.redirectUri || '').trim();
}

function callbackPath(cfg) {
  const keys = ['publicUrl'];
  if (!isRelayPage(cfg.redirectUri)) keys.push('redirectUri');
  let path = '';
  for (const key of keys) {
    try {
      const raw = String(cfg[key] || '').trim();
      if (!raw) continue;
      const u = new URL(raw);
      if (u.pathname && u.pathname !== '/') { path = u.pathname; break; }
    } catch {}
  }
  if (!relayUrl(cfg)) return path || '/callback';
  // En mode relais, le chemin n'est pas enregistre chez Discord : on ajoute l'ID du bot
  // pour que plusieurs bots OAuth2 Restore partagent le meme port sans conflit.
  const sub = String(cfg.subId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!sub) return path || '/callback';
  const base = !path || path === '/callback' ? '/callback' : path.replace(/\/+$/, '');
  return base.endsWith(`/${sub}`) ? base : `${base}/${sub}`;
}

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

function normalizePublicUrl(raw, cfg) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  // En mode relais, le chemin du callback sert seulement au serveur du bot :
  // on impose le chemin calcule (avec l'ID du bot) pour eviter les conflits de port.
  if (relayUrl(cfg) || !u.pathname || u.pathname === '/') u.pathname = callbackPath(cfg);
  return u.toString();
}

async function detectPublicIp() {
  if (ipCache.ip && Date.now() - ipCache.at < IP_TTL) return ipCache.ip;
  const endpoints = ['https://api.ipify.org', 'https://ipv4.icanhazip.com', 'https://ifconfig.me/ip'];
  for (const url of endpoints) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const ip = (await res.text()).trim();
      const v4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every(n => Number(n) <= 255);
      const v6 = ip.includes(':') && /^[0-9a-f:]+$/i.test(ip) && ip.length <= 45;
      if (v4 || v6) {
        ipCache = { ip, at: Date.now() };
        return ip;
      }
    } catch {}
  }
  return null;
}

// URL HTTP(S) que le navigateur du membre doit joindre apres le relais.
// publicUrl est prioritaire ; sinon adresse IP publique detectee + port du bot.
async function publicCallback(cfg, actualPort) {
  const raw = String(cfg.publicUrl || '').trim();
  if (raw) {
    const url = normalizePublicUrl(raw, cfg);
    return url
      ? { url }
      : { error: 'publicUrl invalide : utilise une URL http:// ou https:// complète, par exemple http://1.2.3.4:20280/callback.' };
  }
  const configured = Math.floor(Number(actualPort)) || Math.floor(Number(cfg.port)) || 20280;
  const port = configured > 0 && configured <= 65535 ? configured : 20280;
  const ip = await detectPublicIp();
  if (!ip) {
    return { error: `Adresse publique du bot introuvable : renseigne publicUrl dans config.js (ex. http://1.2.3.4:${port}/callback) et ouvre le port ${port}.` };
  }
  const host = ip.includes(':') ? `[${ip}]` : ip;
  const scheme = cfg.tlsCert && cfg.tlsKey ? 'https' : 'http';
  return { url: `${scheme}://${host}:${port}${callbackPath(cfg)}` };
}

// Discord refuse d'ajouter un membre si le jeton OAuth2 vient d'une autre application (erreur 50025).
function ready(cfg, appId) {
  const id = clientId(cfg, appId);
  if (cfg.clientId && appId && cfg.clientId !== appId) {
    return `Le clientId configuré (${cfg.clientId}) n'est pas celui du bot (${appId}). Discord exige la même application pour le bot et pour OAuth2 : laisse clientId vide dans config.js, l'ID du bot est utilisé automatiquement.`;
  }
  if (!id) return "Application du bot introuvable : impossible de construire le lien OAuth2.";
  if (!cfg.clientSecret) return "clientSecret manquant : ajoute le secret OAuth2 de l'application du bot dans config.js.";
  const relay = relayUrl(cfg);
  const target = relay || String(cfg.redirectUri || '').trim();
  if (!target) return "URL de redirection manquante : laisse redirectUri vide pour utiliser le relais HTTPS par défaut, ou renseigne redirectUri dans config.js.";
  let u;
  try { u = new URL(target); } catch { return relay ? 'relayUrl invalide : URL impossible a lire.' : 'redirectUri invalide : URL impossible a lire.'; }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (relay && u.protocol !== 'https:' && !local) {
    return "relayUrl en http:// refusé par Discord : utilise une URL https:// (par défaut https://nth-oficiell.github.io/glow-oauth/oauth.html).";
  }
  if (!relay && u.protocol === 'http:' && !local) {
    return "redirectUri en http:// refusé par Discord : laisse redirectUri vide pour utiliser le relais HTTPS par défaut, ou utilise https:// (reverse proxy ou tlsCert et tlsKey).";
  }
  if (!/^https?:$/.test(u.protocol)) return 'URL de redirection invalide : utilise une URL https://.';
  return null;
}

function authUrl(cfg, appId, state) {
  const params = new URLSearchParams({
    client_id: clientId(cfg, appId),
    response_type: 'code',
    redirect_uri: effectiveRedirectUri(cfg),
    scope: SCOPES,
  });
  if (state) params.set('state', state);
  return 'https://discord.com/oauth2/authorize?' + params;
}

async function tokenRequest(cfg, data, appId) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...data, client_id: clientId(cfg, appId), client_secret: cfg.clientSecret }),
  });
  let json = {};
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

async function getValidToken(cfg, row, appId) {
  if (row.expires_at > Date.now() / 1000 + 30) return { ok: true, token: row.access_token };
  try {
    const { status, json: tok } = await tokenRequest(cfg, {
      grant_type: 'refresh_token',
      refresh_token: row.refresh_token,
    }, appId);
    if (status !== 200 || !tok.access_token) {
      const error = [tok.error, tok.error_description].filter(Boolean).join(' : ') || 'jeton OAuth2 expiré';
      return { ok: false, status, error };
    }
    const store = require('./store');
    store.saveMember(row.user_id, row.username, tok);
    return { ok: true, token: tok.access_token };
  } catch (e) {
    return { ok: false, status: 0, error: e.message };
  }
}

async function addMember(cfg, guildId, userId, accessToken, attempt = 0) {
  let res;
  try {
    res = await fetch(`${API}/guilds/${guildId}/members/${userId}`, {
      method: 'PUT',
      headers: { Authorization: `Bot ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: accessToken }),
    });
  } catch (e) {
    return { status: 0, code: 0, error: e.message };
  }
  let body = {};
  try { body = await res.json(); } catch {}
  if (res.status === 201 || res.status === 204) return { status: res.status, code: 0, error: null };
  if (res.status === 429 && attempt < 3) {
    const retry = Math.max(0.5, Number(body.retry_after) || 1);
    await sleep(retry * 1000 + 300);
    return addMember(cfg, guildId, userId, accessToken, attempt + 1);
  }
  return { status: res.status, code: Number(body.code) || res.status, error: body.message || `erreur Discord (${res.status})` };
}

function explainError(code, error) {
  const text = String(error || '');
  if (/invalid_client/i.test(text)) return "clientSecret invalide pour l'application du bot";
  if (/invalid_grant/i.test(text)) return "autorisation expirée ou annulée : le membre doit refaire /verify";
  const c = Number(code) || 0;
  if (c === 50025) return 'jeton OAuth2 invalide ou application différente du bot : le membre doit refaire /verify';
  if (c === 50013) return 'permission Créer une invitation manquante pour le bot';
  if (c === 10007) return 'membre introuvable';
  if (c === 10013) return 'utilisateur inconnu';
  if (c === 10004) return 'serveur introuvable';
  if (c === 429) return 'limite de requêtes Discord atteinte, réessaie plus tard';
  return text || `erreur Discord (${c})`;
}

module.exports = {
  API, SCOPES, DEFAULT_RELAY_URL, clientId, isRelayPage, relayUrl, effectiveRedirectUri, callbackPath,
  encodeState, decodeState, publicCallback, detectPublicIp,
  ready, authUrl, tokenRequest, getValidToken, addMember, explainError
};
