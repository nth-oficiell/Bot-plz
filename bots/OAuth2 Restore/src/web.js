const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const botconfig = require('./botconfig');
const store = require('./store');
const { giveVerifyRoleAll } = require('./roles');
const {
  ready, authUrl, tokenRequest, API, relayUrl, effectiveRedirectUri, publicCallback,
  encodeState, decodeState, callbackPath: callbackPathOf
} = require('./oauth');

const servers = (globalThis.__oauth2RestoreWeb ||= new Map());
const nonces = (globalThis.__oauth2RestoreNonces ||= new Map());
const NONCE_TTL = 15 * 60 * 1000;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function page(title, msg) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="font-family:sans-serif;text-align:center;padding:40px"><h1>${esc(title)}</h1><p>${esc(msg)}</p></body></html>`;
}

function sendPage(res, status, title, msg) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page(title, msg));
}

// En mode relais : prepare le lien OAuth2 avec un state signe (callback HTTP du bot + nonce a usage unique).
async function issueAuthUrl(cfg, appId) {
  if (!relayUrl(cfg)) return { url: authUrl(cfg, appId) };
  const cb = await publicCallback(cfg);
  if (cb.error) return { error: cb.error };
  const now = Date.now();
  for (const [k, v] of nonces) if (v.expires < now) nonces.delete(k);
  const nonce = crypto.randomBytes(18).toString('hex');
  nonces.set(nonce, { expires: now + NONCE_TTL, callback: cb.url });
  return {
    url: authUrl(cfg, appId, encodeState({ u: cb.url, n: nonce })),
    callback: cb.url
  };
}

async function handleCallback(cfg, appId, req, res, url, client) {
  if (url.searchParams.get('error')) {
    return sendPage(res, 400, 'Autorisation refusee', "Tu n'as pas autorise le bot. Tu peux relancer /verify quand tu veux.");
  }
  if (relayUrl(cfg)) {
    const state = decodeState(url.searchParams.get('state'));
    const nonce = state && typeof state.n === 'string' ? state.n : '';
    const entry = nonce ? nonces.get(nonce) : null;
    if (!entry || entry.expires < Date.now()) {
      return sendPage(res, 400, 'Lien expire', 'Ce lien a expire ou a deja ete utilise. Relance la commande /verify sur Discord.');
    }
    nonces.delete(nonce);
  }
  const code = url.searchParams.get('code');
  if (!code) return sendPage(res, 400, 'Erreur', 'Code manquant.');
  const { status, json: tok } = await tokenRequest(cfg, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: effectiveRedirectUri(cfg),
  }, appId);
  if (status !== 200 || !tok.access_token) {
    console.warn('[oauth2-restore] echange OAuth2 refuse :', tok.error || status);
    return sendPage(res, 400, 'Erreur', "Autorisation refusee ou invalide. Verifiez clientSecret et l'URL de redirection dans config.js et dans le Developer Portal.");
  }
  const userRes = await fetch(`${API}/users/@me`, {
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  const user = await userRes.json().catch(() => ({}));
  if (!user.id) return sendPage(res, 400, 'Erreur', 'Impossible de lire le profil Discord.');
  store.saveMember(user.id, user.username, tok);
  let roleNote = '';
  if (cfg.verifyRoleId && client) {
    try {
      const role = await giveVerifyRoleAll(client, cfg, user.id);
      if (role.given > 0) roleNote = " Le role de verification t'a ete attribue.";
      else if (role.already > 0) roleNote = ' Tu as deja le role de verification.';
      else if (role.failed > 0) console.warn('[oauth2-restore] role de verification non attribue :', JSON.stringify(role.results.map(r => ({ guildId: r.guildId, reason: r.reason }))));
    } catch (e) {
      console.warn('[oauth2-restore] role de verification :', e.message);
    }
  }
  return sendPage(res, 200, 'Merci !', `Le compte ${user.username} est sauvegarde. Tu pourras etre rajoute automatiquement au serveur.${roleNote} Tu peux fermer cette page.`);
}

function start(sub, client) {
  const id = sub?.id ?? 'default';
  stop(sub);
  const cfg = botconfig.get();
  const appId = client?.user?.id || sub?.appId || cfg.clientId;
  const err = ready(cfg, appId);
  if (err) {
    console.warn('[oauth2-restore] ' + err);
    return null;
  }
  const callbackPath = callbackPathOf(cfg);

  async function onRequest(req, res) {
    try {
      const url = new URL(req.url, `http://localhost:${cfg.port}`);
      if (req.method === 'GET' && url.pathname === callbackPath) {
        return await handleCallback(cfg, appId, req, res, url, client);
      }
      if (req.method === 'GET' && url.pathname === '/') {
        return sendPage(res, 200, 'Bot OAuth2 Restore', `Le serveur fonctionne. Le callback du bot est sur ${callbackPath}.`);
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    } catch (e) {
      console.error('[oauth2-restore]', e);
      try { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Erreur'); } catch {}
    }
  }

  let handler;
  if (cfg.tlsCert && cfg.tlsKey) {
    try {
      handler = https.createServer({ cert: fs.readFileSync(cfg.tlsCert), key: fs.readFileSync(cfg.tlsKey) }, onRequest);
    } catch (e) {
      console.error('[oauth2-restore] certificats HTTPS illisibles :', e.message);
      return null;
    }
  } else {
    handler = http.createServer(onRequest);
  }

  const entry = { server: handler, state: 'starting' };
  handler.on('error', e => {
    entry.state = 'error';
    console.error('[oauth2-restore] serveur web :', e.code === 'EADDRINUSE'
      ? `le port ${cfg.port} est deja utilise (un autre bot OAuth2 Restore tourne peut-etre dessus)`
      : e.message);
  });
  handler.listen(cfg.port, () => {
    entry.state = 'ready';
    console.log(`[oauth2-restore] Callback web sur le port ${cfg.port}${callbackPath}`);
  });
  servers.set(id, entry);
  return handler;
}

function stop(sub) {
  const id = sub?.id ?? 'default';
  const entry = servers.get(id);
  if (entry) {
    try { entry.server.close(); } catch {}
    try { entry.server.closeAllConnections?.(); } catch {}
    servers.delete(id);
  }
}

function isActive(id) {
  return servers.get(id ?? 'default')?.state === 'ready';
}

// Demarre le serveur web si besoin (ex. configuration corrigee apres le demarrage du bot).
async function ensure(sub, client) {
  const id = sub?.id ?? 'default';
  let entry = servers.get(id);
  if (entry?.state === 'ready') return true;
  if (!entry || entry.state === 'error') {
    start(sub, client);
    entry = servers.get(id);
  }
  if (!entry) return false;
  if (entry.state === 'starting') {
    await new Promise(resolve => {
      if (entry.state !== 'starting') return resolve();
      const t = setTimeout(resolve, 1500);
      const done = () => { clearTimeout(t); resolve(); };
      entry.server.once('listening', done);
      entry.server.once('error', done);
    });
  }
  return entry.state === 'ready';
}

module.exports = { start, stop, ensure, isActive, issueAuthUrl };
