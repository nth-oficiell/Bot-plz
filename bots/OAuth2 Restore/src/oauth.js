const API = 'https://discord.com/api/v10';
const SCOPES = 'identify guilds.join';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// L'application OAuth2 doit etre exactement celle du bot (son token).
function clientId(cfg, appId) {
  return appId || cfg.clientId || '';
}

// Discord refuse d'ajouter un membre si le jeton OAuth2 vient d'une autre application (erreur 50025).
function ready(cfg, appId) {
  const id = clientId(cfg, appId);
  if (cfg.clientId && appId && cfg.clientId !== appId) {
    return `Le clientId configure (${cfg.clientId}) n'est pas celui du bot (${appId}). Discord exige la meme application pour le bot et pour OAuth2 : laissez clientId vide dans config.js, l'ID du bot est utilise automatiquement.`;
  }
  if (!id) return "Application du bot introuvable : impossible de construire le lien OAuth2.";
  if (!cfg.clientSecret) return "clientSecret manquant : ajoutez le secret OAuth2 de l'application du bot dans config.js.";
  if (!cfg.redirectUri) return "redirectUri manquant : ajoutez l'URL de redirection dans config.js et dans le Developer Portal (OAuth2 > Redirects).";
  let u;
  try { u = new URL(cfg.redirectUri); } catch { return 'redirectUri invalide : URL impossible a lire.'; }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol === 'http:' && !local) return "redirectUri en http:// refuse par Discord : utilisez une URL https:// (reverse proxy ou tlsCert et tlsKey).";
  if (!/^https?:$/.test(u.protocol)) return 'redirectUri invalide : utilisez une URL https://.';
  return null;
}

function authUrl(cfg, appId) {
  return 'https://discord.com/oauth2/authorize?' + new URLSearchParams({
    client_id: clientId(cfg, appId),
    response_type: 'code',
    redirect_uri: cfg.redirectUri,
    scope: SCOPES,
  });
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
      const error = [tok.error, tok.error_description].filter(Boolean).join(' : ') || 'jeton OAuth2 expire';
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
  if (/invalid_grant/i.test(text)) return "autorisation expiree ou annulee : relance /verify";
  const c = Number(code) || 0;
  if (c === 50025) return 'jeton OAuth2 invalide ou application differente du bot : relance /verify';
  if (c === 50013) return 'permission Creer une invitation manquante pour le bot';
  if (c === 10007) return 'membre introuvable';
  if (c === 10013) return 'utilisateur inconnu';
  if (c === 10004) return 'serveur introuvable';
  if (c === 429) return 'limite de requetes Discord atteinte, reessayez plus tard';
  return text || `erreur Discord (${c})`;
}

module.exports = { API, SCOPES, clientId, ready, authUrl, tokenRequest, getValidToken, addMember, explainError };
