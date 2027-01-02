const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const botconfig = require('./botconfig');
const store = require('./store');
const { container } = require('./ui');
const { giveVerifyRoleAll, hasRole } = require('./roles');
const {
  ready, authUrl, tokenRequest, API, relayUrl, effectiveRedirectUri, publicCallback,
  encodeState, decodeState, callbackPath: callbackPathOf
} = require('./oauth');

const servers = (globalThis.__oauth2RestoreWeb ||= new Map());
const closing = (globalThis.__oauth2RestoreWebClosing ||= new Map());
const nonces = (globalThis.__oauth2RestoreNonces ||= new Map());
// Serveur HTTP partage par tous les bots OAuth2 Restore du meme manager (un seul port public).
// port -> { server, port, secure, routes: Map<chemin, handler>, owners: Map<token, chemin> }
const shared = (globalThis.__oauth2RestoreShared ||= new Map());
const sharedClosing = (globalThis.__oauth2RestoreSharedClosing ||= new Map());
// Si publicUrl est vide et que le port demande est pris, le bot essaie les ports suivants.
const FALLBACK_PORTS = 30;
const PORT_RETRY_MS = 250;
const CLOSE_TIMEOUT_MS = 1500;

// Cle du serveur web : l'ID de l'abonnement (sub.id), ou a defaut subId de config.js.
function entryKey(sub, cfg) {
  const raw = sub && typeof sub === 'object' && sub.id !== undefined && sub.id !== null ? sub.id : cfg?.subId;
  return raw !== undefined && raw !== null && String(raw).trim() !== '' ? raw : 'default';
}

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

// Jeton stable du bot : le meme lien /verify fonctionne pour tous les membres, sans expiration.
// Il change seulement si le clientSecret ou l'application du bot change.
function relayNonce(cfg, appId) {
  return crypto.createHmac('sha256', String(cfg.clientSecret || ''))
    .update(`oauth2-restore:${appId || ''}`)
    .digest('base64url');
}

function validRelayNonce(cfg, appId, nonce) {
  if (!nonce) return false;
  const a = Buffer.from(String(nonce));
  const b = Buffer.from(relayNonce(cfg, appId));
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  // Anciens liens a usage unique encore en memoire (avant mise a jour).
  const old = nonces.get(String(nonce));
  return !!(old && old.expires >= Date.now());
}

// En mode relais : prepare le lien OAuth2 avec un state signe (callback HTTP du bot + jeton stable).
async function issueAuthUrl(cfg, appId, actualPort) {
  if (!relayUrl(cfg)) return { url: authUrl(cfg, appId) };
  const cb = await publicCallback(cfg, actualPort);
  if (cb.error) return { error: cb.error };
  const nonce = relayNonce(cfg, appId);
  return {
    url: authUrl(cfg, appId, encodeState({ u: cb.url, n: nonce })),
    callback: cb.url
  };
}

// Prévient dans le salon choisi sur le site, sur chaque serveur où la personne est membre.
async function logVerified(client, user) {
  for (const guild of client?.guilds?.cache?.values?.() || []) {
    const ch = guild.channels.cache.get(client.panelConf?.(guild.id)?.oa?.log);
    if (!ch || !await guild.members.fetch(user.id).catch(() => null)) continue;
    await ch.send(container({ title: 'Compte vérifié', body: `<@${user.id}> peut maintenant être rajouté si le serveur est recréé.` })).catch(() => {});
  }
}

async function handleCallback(cfg, appId, req, res, url, client) {
  if (url.searchParams.get('error')) {
    return sendPage(res, 400, 'Autorisation refusée', "Tu n'as pas autorisé le bot. Tu peux relancer /verify quand tu veux.");
  }
  if (relayUrl(cfg)) {
    const state = decodeState(url.searchParams.get('state'));
    const nonce = state && typeof state.n === 'string' ? state.n : '';
    if (!validRelayNonce(cfg, appId, nonce)) {
      return sendPage(res, 400, 'Lien invalide', 'Ce lien est invalide. Relance la commande /verify sur Discord.');
    }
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
    return sendPage(res, 400, 'Erreur', "Autorisation refusée ou invalide. Le propriétaire du bot doit vérifier clientSecret et l'URL de redirection dans config.js et dans le Developer Portal.");
  }
  const userRes = await fetch(`${API}/users/@me`, {
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  const user = await userRes.json().catch(() => ({}));
  if (!user.id) return sendPage(res, 400, 'Erreur', 'Impossible de lire le profil Discord.');
  store.saveMember(user.id, user.username, tok);
  logVerified(client, user).catch(() => {});
  let roleNote = '';
  if (client && hasRole(client, cfg)) {
    try {
      const role = await giveVerifyRoleAll(client, cfg, user.id);
      if (role.given > 0) roleNote = " Le rôle de vérification t'a été donné.";
      else if (role.already > 0) roleNote = ' Tu as déjà le rôle de vérification.';
      else if (role.failed > 0) console.warn('[oauth2-restore] role de verification non attribue :', JSON.stringify(role.results.map(r => ({ guildId: r.guildId, reason: r.reason }))));
    } catch (e) {
      console.warn('[oauth2-restore] role de verification :', e.message);
    }
  }
  return sendPage(res, 200, 'Merci !', `Le compte ${user.username} est sauvegardé. Tu pourras être rajouté automatiquement au serveur.${roleNote} Tu peux fermer cette page.`);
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

// Un seul serveur ecoute par port : chaque bot enregistre son propre chemin de callback.
function dispatchShared(sh, req, res) {
  const fail = e => {
    console.error('[oauth2-restore]', e);
    try { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Erreur'); } catch {}
  };
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && sh && sh.routes.has(url.pathname)) {
      Promise.resolve(sh.routes.get(url.pathname)(req, res, url)).catch(fail);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      return sendPage(res, 200, 'Bot OAuth2 Restore', 'Le serveur fonctionne.');
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (e) { fail(e); }
}

// Serialise l'ouverture et la fermeture des ports entre toutes les copies du bot.
function withPortLock(fn) {
  const prev = globalThis.__oauth2RestorePortOps || Promise.resolve();
  const next = prev.then(fn, fn);
  globalThis.__oauth2RestorePortOps = next.catch(() => {});
  return next;
}

async function releaseEntry(entry) {
  if (!entry || entry.released) return;
  entry.released = true;
  const sh = entry.shared;
  const srv = entry.server;
  entry.shared = null;
  entry.server = null;
  if (sh) {
    const route = sh.owners.get(entry.token);
    if (route !== undefined) {
      if (sh.routes.get(route) === entry.handler) {
        sh.routes.delete(route);
        if (sh.panel) { try { globalThis.__glowPanelRoutes?.remove?.(route); } catch {} }
      }
      sh.owners.delete(entry.token);
    }
    if (sh.owners.size > 0) return;
    if (shared.get(sh.port) === sh) shared.delete(sh.port);
    if (sh.panel) return; // le serveur appartient au panneau web : on ne le ferme pas
    const p = closeServer(sh.server);
    sharedClosing.set(sh.port, p);
    p.finally(() => { if (sharedClosing.get(sh.port) === p) sharedClosing.delete(sh.port); });
    await p;
    return;
  }
  if (srv) await closeServer(srv);
}

// Ouvre le port demande ou rejoint le serveur deja ouvert par un autre bot du manager.
function acquirePort(entry, cfg, candidate, routePath, handler, secure) {
  return withPortLock(async () => {
    const pending = sharedClosing.get(candidate);
    if (pending) { try { await pending; } catch {} }
    if (entry.stopped || servers.get(entry.id) !== entry) return { stopped: true };
    if (candidate > 0) {
      const sh = shared.get(candidate);
      if (sh) {
        if (sh.secure !== secure) {
          return { error: `Le port ${candidate} est deja utilise par un autre bot OAuth2 Restore avec un autre mode (HTTP/HTTPS). Utilise le meme mode pour tous les bots.` };
        }
        if (sh.routes.has(routePath)) {
          return { error: `Le chemin ${routePath} du port ${candidate} est deja utilise par un autre bot OAuth2 Restore. Laisse publicUrl vide dans config.js puis relance /verify.` };
        }
        if (sh.panel && !globalThis.__glowPanelRoutes?.add?.(routePath, handler)) {
          return { error: `Le chemin ${routePath} du port ${candidate} est deja utilise sur le panneau web.` };
        }
        sh.routes.set(routePath, handler);
        sh.owners.set(entry.token, routePath);
        entry.shared = sh;
        entry.handler = handler;
        entry.port = candidate;
        return { port: candidate, shared: true };
      }
      // Le panneau web du manager tient deja le port public : le callback passe par son serveur
      // au lieu d'ouvrir un second serveur sur le meme port (sinon le panneau basculerait sur un port invisible).
      const routes = globalThis.__glowPanelRoutes;
      if (!sh && !secure && routes && routes.port === candidate && typeof routes.add === 'function') {
        if (!routes.add(routePath, handler)) {
          return { error: `Le chemin ${routePath} du port ${candidate} est deja utilise sur le panneau web.` };
        }
        const panelShared = {
          server: null, port: candidate, secure, panel: true,
          routes: new Map([[routePath, handler]]),
          owners: new Map([[entry.token, routePath]]),
        };
        shared.set(candidate, panelShared);
        entry.shared = panelShared;
        entry.handler = handler;
        entry.port = candidate;
        return { port: candidate, shared: true };
      }
    }
    const holder = { sh: null };
    let server;
    try {
      server = makeServer(cfg, (req, res) => dispatchShared(holder.sh, req, res));
    } catch (e) {
      return { error: e.code === 'TLS_READ' ? e.message : `Serveur web impossible a creer : ${e.message}` };
    }
    try {
      const port = await tryListen(server, candidate);
      const sh = {
        server,
        port,
        secure,
        routes: new Map([[routePath, handler]]),
        owners: new Map([[entry.token, routePath]]),
      };
      holder.sh = sh;
      shared.set(port, sh);
      server.on('error', e => console.error('[oauth2-restore] serveur web :', e.message));
      entry.server = server;
      entry.shared = sh;
      entry.handler = handler;
      entry.port = port;
      return { port };
    } catch (e) {
      await closeServer(server);
      return { listenError: e };
    }
  });
}

// Sur Linux (KataBump, VPS...), retrouve le processus qui ecoute sur un port via /proc.
function findPortHolder(port) {
  try {
    const hexPort = port.toString(16).toUpperCase().padStart(4, '0');
    const inodes = new Set();
    for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
      let text = '';
      try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
      for (const line of text.split('\n').slice(1)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length < 10 || cols[3] !== '0A') continue;
        if (!cols[1].endsWith(`:${hexPort}`)) continue;
        inodes.add(cols[9]);
      }
    }
    if (!inodes.size) return null;
    for (const pid of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue;
      let fds;
      try { fds = fs.readdirSync(`/proc/${pid}/fd`); } catch { continue; }
      for (const fd of fds) {
        let link;
        try { link = fs.readlinkSync(`/proc/${pid}/fd/${fd}`); } catch { continue; }
        const m = /^socket:\[(\d+)\]$/.exec(link);
        if (!m || !inodes.has(m[1])) continue;
        let cmd = '';
        try { cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').trim(); } catch {}
        return { pid: Number(pid), cmd };
      }
    }
  } catch {}
  return null;
}

function listenError(e, port, fixed) {
  const code = e?.code || '';
  if (code === 'EADDRINUSE') {
    if (!fixed) return `Aucun port libre pour le serveur web : le port ${port} et les ${FALLBACK_PORTS} ports suivants sont deja utilises.`;
    const holder = findPortHolder(port);
    const who = holder
      ? ` Le processus ${holder.pid}${holder.cmd ? ` (\`${holder.cmd.slice(0, 120)}\`)` : ''} l'utilise.`
      : '';
    return `Le port ${port} est deja utilise par un autre programme ou un ancien processus.${who} Les bots OAuth2 Restore de ce manager partagent le meme port automatiquement. Libere le port ${port} ou redemarre l'hebergeur.`;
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
    // Attend la fermeture d'un eventuel ancien serveur (redemarrage du bot).
    if (entry.prev) {
      if (entry.prev.promise) { try { await entry.prev.promise; } catch {} }
      await releaseEntry(entry.prev);
    }
    const waitClose = closing.get(id);
    if (waitClose) { try { await waitClose; } catch {} }
    if (entry.stopped || servers.get(id) !== entry) {
      entry.state = 'stopped';
      return entry;
    }
    const cfg = botconfig.get();
    const appId = client?.user?.id || sub?.appId || cfg.clientId;
    const err = ready(cfg, appId);
    if (err) {
      entry.state = 'error';
      entry.error = err;
      return entry;
    }
    const routePath = callbackPathOf(cfg);
    const candidates = candidatePorts(cfg);
    const fixed = candidates.length === 1;
    const wantPort = candidates[0];
    const platform = platformPort(cfg);
    if (platform && !String(cfg.publicUrl || '').trim()) {
      console.log(`[oauth2-restore] port fourni par l'hebergeur : ${platform}`);
    } else if (!fixed && wantPort < 1024) {
      console.warn(`[oauth2-restore] aucun port d'hebergeur detecte (SERVER_PORT) : le port ${wantPort} est souvent reserve par l'hebergeur.`);
    }

    const handler = (req, res, url) => handleCallback(cfg, appId, req, res, url, client);
    const secure = !!(cfg.tlsCert && cfg.tlsKey);

    let lastErr = null;
    let lastPort = wantPort;
    for (const candidate of candidates) {
      if (entry.stopped || servers.get(id) !== entry) {
        entry.state = 'stopped';
        return entry;
      }
      // Port impose : quelques essais pour laisser un ancien processus liberer le port.
      const attempts = candidate === wantPort ? (fixed ? 4 : 2) : 1;
      let acquired = null;
      for (let a = 0; a < attempts; a++) {
        const r = await acquirePort(entry, cfg, candidate, routePath, handler, secure);
        if (r.stopped) {
          entry.state = 'stopped';
          return entry;
        }
        if (r.error) {
          entry.state = 'error';
          entry.error = r.error;
          return entry;
        }
        if (r.port) { acquired = r; break; }
        lastErr = r.listenError;
        lastPort = candidate;
        if (r.listenError?.code === 'EADDRINUSE' && a + 1 < attempts) {
          await new Promise(resolve => setTimeout(resolve, fixed ? 300 : PORT_RETRY_MS));
          continue;
        }
        break;
      }
      if (!acquired) continue;
      const port = acquired.port;
      if (entry.stopped || servers.get(id) !== entry) {
        entry.state = 'stopped';
        await releaseEntry(entry);
        return entry;
      }
      entry.state = 'ready';
      entry.error = null;
      if (!fixed && port !== wantPort) {
        console.warn(`[oauth2-restore] port ${wantPort} indisponible (${lastErr?.code || 'erreur'}), serveur web demarre sur le port ${port}. Ouvre aussi ce port ou renseigne publicUrl.`);
      }
      console.log(`[oauth2-restore] Callback web sur le port ${port}${routePath}${acquired.shared ? ' (port partage)' : ''}`);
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
  const id = entryKey(sub, botconfig.get());
  const prev = servers.get(id);
  if (prev) {
    prev.stopped = true;
    servers.delete(id);
  }
  const entry = {
    id, token: crypto.randomBytes(8).toString('hex'), server: null, shared: null, handler: null,
    state: 'starting', port: 0, error: null, stopped: false, released: false, prev
  };
  servers.set(id, entry);
  entry.promise = boot(id, entry, sub, client);
  return entry;
}

function stop(sub) {
  const id = entryKey(sub, botconfig.get());
  const entry = servers.get(id);
  if (!entry) return closing.get(id) || Promise.resolve();
  entry.stopped = true;
  if (entry.state !== 'error') entry.state = 'stopped';
  servers.delete(id);
  const p = (async () => {
    if (entry.promise) { try { await entry.promise; } catch {} }
    await releaseEntry(entry);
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
  const id = entryKey(sub, botconfig.get());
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
