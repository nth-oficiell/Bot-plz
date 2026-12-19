const API = 'https://discord.com/api/v10';
const SCOPES = 'identify guilds.join';

const sleep = ms => new Promise(r => setTimeout(r, ms));

function ready(cfg) {
  if (!cfg.clientId || !cfg.clientSecret || !cfg.redirectUri) {
    return 'Configuration incomplete : renseignez clientId, clientSecret et redirectUri dans config.js.';
  }
  return null;
}

function authUrl(cfg) {
  return 'https://discord.com/oauth2/authorize?' + new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: cfg.redirectUri,
    scope: SCOPES,
  });
}

async function tokenRequest(cfg, data) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...data, client_id: cfg.clientId, client_secret: cfg.clientSecret }),
  });
  let json = {};
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

async function getValidToken(cfg, row) {
  if (row.expires_at > Date.now() / 1000) return row.access_token;
  const { status, json: tok } = await tokenRequest(cfg, {
    grant_type: 'refresh_token',
    refresh_token: row.refresh_token,
  });
  if (status !== 200) return null;
  const store = require('./store');
  store.saveMember(row.user_id, row.username, tok);
  return tok.access_token;
}

async function addMember(cfg, guildId, userId, accessToken) {
  const res = await fetch(`${API}/guilds/${guildId}/members/${userId}`, {
    method: 'PUT',
    headers: { Authorization: `Bot ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ access_token: accessToken }),
  });
  if (res.status === 429) {
    let retry = 1;
    try { retry = (await res.json()).retry_after || 1; } catch {}
    await sleep(retry * 1000 + 500);
    return addMember(cfg, guildId, userId, accessToken);
  }
  return res.status; // 201 = ajoute, 204 = deja present
}

module.exports = { API, SCOPES, ready, authUrl, tokenRequest, getValidToken, addMember };
