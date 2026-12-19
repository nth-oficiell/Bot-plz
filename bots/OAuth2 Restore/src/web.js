const http = require('http');
const botconfig = require('./botconfig');
const store = require('./store');
const { ready, tokenRequest, API } = require('./oauth');

const servers = (globalThis.__oauth2RestoreWeb ||= new Map());

function page(title, msg) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title>` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="font-family:sans-serif;text-align:center;padding:40px"><h1>${title}</h1><p>${msg}</p></body></html>`;
}

async function handleCallback(cfg, req, res, url) {
  const code = url.searchParams.get('code');
  if (!code) {
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page('Erreur', 'Code manquant.'));
  }
  const { status, json: tok } = await tokenRequest(cfg, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: cfg.redirectUri,
  });
  if (status !== 200 || !tok.access_token) {
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page('Erreur', 'Autorisation refusee ou invalide.'));
  }
  const userRes = await fetch(`${API}/users/@me`, {
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  const user = await userRes.json();
  if (!user.id) {
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page('Erreur', 'Impossible de lire le profil Discord.'));
  }
  store.saveMember(user.id, user.username, tok);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  return res.end(page('Merci !', 'Tu pourras etre reajoute automatiquement si le serveur est recree. Tu peux fermer cette page.'));
}

function start(sub) {
  const id = sub?.id ?? 'default';
  const old = servers.get(id);
  if (old) {
    try { old.close(); } catch {}
    servers.delete(id);
  }
  const cfg = botconfig.get();
  if (ready(cfg)) {
    console.warn('[oauth2-restore] ' + ready(cfg));
    return null;
  }
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://localhost:${cfg.port}`);
      if (req.method === 'GET' && url.pathname === '/callback') {
        return await handleCallback(cfg, req, res, url);
      }
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(page('Bot OAuth2 Restore', "Le serveur fonctionne. Ajoute /callback a l'URL dans le Developer Portal."));
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    } catch (e) {
      console.error('[oauth2-restore]', e);
      try { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Erreur'); } catch {}
    }
  });
  server.on('error', e => console.error('[oauth2-restore] serveur web :', e.message));
  server.listen(cfg.port, () => console.log(`[oauth2-restore] Callback web sur le port ${cfg.port}`));
  servers.set(id, server);
  return server;
}

function stop(sub) {
  const id = sub?.id ?? 'default';
  const s = servers.get(id);
  if (s) {
    try { s.close(); } catch {}
    servers.delete(id);
  }
}

module.exports = { start, stop };
