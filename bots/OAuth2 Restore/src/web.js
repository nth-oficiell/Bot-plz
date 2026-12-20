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
const closing = (globalThis.__oauth2RestoreWebClosing ||= new Map());
const nonces = (globalThis.__oauth2RestoreNonces ||= new Map());
const NONCE_TTL = 15 * 60 * 1000;
// Si publicUrl est vide et que le port demande est pris, le bot essaie les ports suivants.
const FALLBACK_PORTS = 30;
const PORT_RETRY_MS = 250;
const CLOSE_TIMEOUT_MS = 1500;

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
async function issueAuthUrl(cfg, appId, actualPort) {
  if (!relayUrl(cfg)) return { url: authUrl(cfg, appId) };
  const cb = await publicCallback(cfg, actualPort);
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

function closeServer(server) {
  return new Promise(resolve => {
    if (!server || !server.listening) return resolve();
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); resolve(); };
    const timer = setTimeout(finish, CLOSE_TIMEOUT_MS);
    try {
      server.closeAllConnections?.();
      server.close(() => finish());
    } catch { finish(); }
  });
}

function requestedPort(cfg) {
  const p = Math.floor(Number(cfg.port));
  return p > 0 && p <= 65535 ? p : 20280;
}

// Si publicUrl est une URL http:// avec un port explicite (ex. http://1.2.3.4:25565/callback),
// le bot ecoute sur ce port.
function publicUrlPort(cfg) {
  try {
    const raw = String(cfg.publicUrl || '').trim();
    if (!raw) return 0;
    const u = new URL(raw);
    if (u.protocol !== 'http:' || !u.port) return 0;
    const p = Number(u.port);
    return p > 0 && p <= 65535 ? p : 0;
  } catch { return 0; }
}

// Port public fourni par l'hebergeur (Pterodactyl/KataBump : SERVER_PORT, autres : PORT).
function platformPort(cfg) {
  const p = Math.floor(Number(cfg.platformPort));
  return p > 0 && p <= 65535 ? p : 0;
}

function candidatePorts(cfg) {
  const hasPublicUrl = !!String(cfg.publicUrl || '').trim();
  const platform = platformPort(cfg);
  if (hasPublicUrl) return [publicUrlPort(cfg) || platform || requestedPort(cfg)];
  // Sur un hebergeur qui fournit un seul port public, c'est le seul port joignable.
  if (platform) return [platform];
  const base = requestedPort(cfg);
  const list = [];
  for (let i = 0; i < FALLBACK_PORTS; i++) {
    const p = base + i;
    if (p > 65535) break;
    if (p > 0) list.push(p);
  }
  list.push(0); // port libre choisi par le systeme
  return list;
}

function makeServer(cfg, onRequest) {
  if (cfg.tlsCert && cfg.tlsKey) {
    let cert, key;
    try {
      cert = fs.readFileSync(cfg.tlsCert);
      key = fs.readFileSync(cfg.tlsKey);
    } catch (e) {
      const err = new Error(`Certificats HTTPS illisibles : ${e.message}`);
      err.code = 'TLS_READ';
      throw err;
    }
    return https.createServer({ cert, key }, onRequest);
  }
  return http.createServer(onRequest);
}

function tryListen(server, port) {
  return new Promise((resolve, reject) => {
    const done = () => {
      server.off('error', onError);
      server.off('listening', onListening);
    };
    const onError = e => { done(); reject(e); };
    const onListening = () => { done(); resolve(server.address()?.port || port); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port);
  });
}

function listenError(e, port, fixed) {
  const code = e?.code || '';
  if (code === 'EADDRINUSE') {
    return fixed
      ? `Le port ${port} est deja utilise alors qu'il est impose (publicUrl ou port fourni par l'hebergeur). Libere le port ${port} ou change la configuration.`
      : `Aucun port libre pour le serveur web : le port ${port} et les ${FALLBACK_PORTS} ports suivants sont deja utilises.`;
  }
  if (code === 'EACCES') {
    return fixed
      ? `Le systeme refuse d'ouvrir le port ${port} (acces interdit) alors qu'il est impose (publicUrl ou port fourni par l'hebergeur).`
      : `Le systeme refuse d'ouvrir le port ${port} (acces interdit). Change port dans config.js.`;
  }
  return `Le serveur web n'a pas pu demarrer${port ? ` sur le port ${port}` : ''} : ${e?.message || code || 'erreur inconnue'}.`;
}

async function boot(id, entry, sub, client) {
  try {
    const cfg = botconfig.get();
    const appId = client?.user?.id || sub?.appId || cfg.clientId;
    const err = ready(cfg, appId);
    if (err) {
      entry.state = 'error';
      entry.error = err;
      return entry;
    }
    const callbackPath = callbackPathOf(cfg);
    const candidates = candidatePorts(cfg);
    const fixed = candidates.length === 1;
    const wantPort = candidates[0];
    const platform = platformPort(cfg);
    if (platform && !String(cfg.publicUrl || '').trim()) {
      console.log(`[oauth2-restore] port fourni par l'hebergeur : ${platform}`);
    } else if (!fixed && wantPort < 1024) {
      console.warn(`[oauth2-restore] aucun port d'hebergeur detecte (SERVER_PORT) : le port ${wantPort} est souvent reserve par l'hebergeur.`);
    }

    async function onRequest(req, res) {
      try {
        const url = new URL(req.url || '/', 'http://localhost');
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

    // Attend la fermeture d'un eventuel ancien serveur (redemarrage du bot).
    if (entry.prev) {
      if (entry.prev.promise) { try { await entry.prev.promise; } catch {} }
      if (entry.prev.server) await closeServer(entry.prev.server);
    }
    const waitClose = closing.get(id);
    if (waitClose) { try { await waitClose; } catch {} }
    if (entry.stopped || servers.get(id) !== entry) {
      entry.state = 'stopped';
      return entry;
    }

    let lastErr = null;
    let lastPort = wantPort;
    for (const candidate of candidates) {
      if (entry.stopped || servers.get(id) !== entry) {
        entry.state = 'stopped';
        return entry;
      }
      let server;
      try {
        server = makeServer(cfg, onRequest);
      } catch (e) {
        entry.state = 'error';
        entry.error = e.code === 'TLS_READ' ? e.message : `Serveur web impossible a creer : ${e.message}`;
        return entry;
      }
      const attempts = candidate === wantPort && !fixed ? 2 : 1;
      let port = 0;
      let ok = false;
      for (let a = 0; a < attempts; a++) {
        try {
          port = await tryListen(server, candidate);
          ok = true;
          break;
        } catch (e) {
          lastErr = e;
          lastPort = candidate;
          if (e.code === 'EADDRINUSE' && a + 1 < attempts) {
            await new Promise(r => setTimeout(r, PORT_RETRY_MS));
            continue;
          }
          break;
        }
      }
      if (!ok) {
        await closeServer(server);
        continue;
      }
      if (entry.stopped || servers.get(id) !== entry) {
        entry.state = 'stopped';
        await closeServer(server);
        return entry;
      }
      entry.server = server;
      entry.port = port;
      entry.state = 'ready';
      entry.error = null;
      server.on('error', e => console.error('[oauth2-restore] serveur web :', e.message));
      if (!fixed && port !== wantPort) {
        console.warn(`[oauth2-restore] port ${wantPort} indisponible (${lastErr?.code || 'erreur'}), serveur web demarre sur le port ${port}. Ouvre aussi ce port ou renseigne publicUrl.`);
      }
      console.log(`[oauth2-restore] Callback web sur le port ${port}${callbackPath}`);
      return entry;
    }
    entry.state = 'error';
    entry.error = listenError(lastErr, lastPort || wantPort, fixed);
    return entry;
  } catch (e) {
    entry.state = 'error';
    entry.error = `Serveur web : ${e.message}`;
    return entry;
  }
}

function start(sub, client) {
  const id = sub?.id ?? 'default';
  const prev = servers.get(id);
  if (prev) {
    prev.stopped = true;
    servers.delete(id);
  }
  const entry = { server: null, state: 'starting', port: 0, error: null, stopped: false, prev };
  servers.set(id, entry);
  entry.promise = boot(id, entry, sub, client);
  return entry;
}

function stop(sub) {
  const id = sub?.id ?? 'default';
  const entry = servers.get(id);
  if (!entry) return closing.get(id) || Promise.resolve();
  entry.stopped = true;
  if (entry.state !== 'error') entry.state = 'stopped';
  servers.delete(id);
  const p = (async () => {
    if (entry.promise) { try { await entry.promise; } catch {} }
    await closeServer(entry.server);
  })();
  closing.set(id, p);
  p.finally(() => { if (closing.get(id) === p) closing.delete(id); });
  return p;
}

function isActive(id) {
  return servers.get(id ?? 'default')?.state === 'ready';
}

// Demarre le serveur web si besoin (ex. configuration corrigee apres le demarrage du bot).
// Retourne { ok, port } ou { ok: false, error }.
async function ensure(sub, client) {
  const id = sub?.id ?? 'default';
  let entry = servers.get(id);
  if (!entry || entry.state === 'stopped') {
    entry = start(sub, client);
  } else if (entry.state === 'starting') {
    try { await entry.promise; } catch {}
    entry = servers.get(id) || entry;
  }
  if (entry.state === 'error') {
    entry = start(sub, client);
  }
  if (entry.state === 'starting' && entry.promise) {
    try { await entry.promise; } catch {}
    entry = servers.get(id) || entry;
  }
  if (entry?.state === 'ready') return { ok: true, port: entry.port };
  return { ok: false, error: entry?.error || "Le serveur web du bot n'a pas pu demarrer." };
}

module.exports = { start, stop, ensure, isActive, issueAuthUrl };
