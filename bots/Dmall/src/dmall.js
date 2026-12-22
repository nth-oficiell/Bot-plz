const { Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const botconfig = require('./botconfig');
const senders = require('./senders');
const optout = require('./optout');
const closedDm = require('./closed');
const spam = require('./spam');
const message = require('./message');
const { tb, sep, panel, bar, green, red, gold } = require('./ui');

// Moteur d'envoi et panneaux de progression / resultat du Multibot (fichier d'origine, sans emoji).
const concurrency = 12;          // envois en parallele par bot (garde la cadence saturee malgre la latence)
const delay = 0;                 // delai (ms) entre deux MP pour un meme bot (0 = turbo)
const requestsPerSecond = 45;    // debit max de requetes REST par bot (Discord : 50/s global)
const openRequestsPerSecond = 2; // ouverture de nouveaux MP par bot (trop rapide = 40003 puis quarantaine anti-spam)
const MIN_OPEN_RPS = 0.5;        // cadence d'ouverture minimale apres une limitation 40003
const OPEN_RPS_STEP = 0.25;      // remontee progressive de la cadence d'ouverture a chaque DMall sans 40003
const retries = 3;               // tentatives supplementaires sur 5xx / reseau
const MAX_429_RETRIES = 12;      // essais sur 429 avant d'abandonner un MP
const MAX_THROTTLE_RETRIES = 3;  // essais sur 40004 (envoi desactive) avant pause du bot
const MAX_OPEN_THROTTLE_RETRIES = 1; // essai sur 40003 (ouverture) avant de couper les ouvertures du bot
const FAILURE_STREAK_LIMIT = 20; // echecs d'affilee sans succes : bot mis en pause pour ce DMall
const REQUEST_TIMEOUT_MS = Math.max(5000, Number(process.env.DMALL_REQUEST_TIMEOUT_MS) || 45000);
const progressInterval = 2000;   // rafraichissement du panneau de progression (ms)
const DM_CACHE_LIMIT = 50000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Cache des salons MP par client + cadenceur (pacing) par client.
const dmCaches = new WeakMap();
const cacheVersions = new WeakMap();
const pacers = new WeakMap();
const clientTokens = new WeakMap();
// Salons MP connus et cadence d'ouverture apprise, sauvegardes sur disque (par token hashe).
const CACHE_FILE = path.join(botconfig.dataDir(), 'dmcache.json');
let persisted = null;

function tokenKey(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 16);
}

function clampOpenRps(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return openRequestsPerSecond;
  return Math.round(Math.min(openRequestsPerSecond, Math.max(MIN_OPEN_RPS, n)) * 100) / 100;
}

// Fichier dmcache.json : salons MP connus (tokens) + cadence d'ouverture apprise (pacing).
function readPersisted() {
  if (persisted) return persisted;
  persisted = { tokens: new Map(), pacing: new Map() };
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    for (const [key, entries] of Object.entries(raw?.tokens || {})) {
      if (!entries || typeof entries !== 'object') continue;
      const map = new Map();
      for (const [uid, v] of Object.entries(entries)) {
        if (Array.isArray(v) && typeof v[0] === 'string' && v[0]) {
          map.set(String(uid), { id: v[0], username: String(v[1] || ''), display: String(v[2] || '') });
        }
      }
      if (map.size) persisted.tokens.set(key, map);
    }
    for (const [key, p] of Object.entries(raw?.pacing || {})) {
      if (!p || typeof p !== 'object') continue;
      const rps = Number(p.openRps);
      if (!Number.isFinite(rps) || rps <= 0) continue;
      persisted.pacing.set(key, { openRps: clampOpenRps(rps), throttled: !!p.throttled });
    }
  } catch {}
  return persisted;
}

// Cadence d'ouverture au debut d'un DMall : un bot qui a pris un 40003 repart a sa cadence reduite,
// sinon il remonte progressivement vers 2/s.
function startOpenRps(token) {
  if (!token) return openRequestsPerSecond;
  const entry = readPersisted().pacing.get(tokenKey(token));
  if (!entry) return openRequestsPerSecond;
  if (entry.throttled) return entry.openRps;
  return clampOpenRps(entry.openRps + OPEN_RPS_STEP);
}

function cacheOf(client, token) {
  if (token) clientTokens.set(client, token);
  let cache = dmCaches.get(client);
  if (!cache) {
    cache = new Map();
    const tk = clientTokens.get(client);
    if (tk) {
      const saved = readPersisted().tokens.get(tokenKey(tk));
      if (saved) for (const [uid, entry] of saved) { if (cache.size >= DM_CACHE_LIMIT) break; cache.set(uid, entry); }
    }
    dmCaches.set(client, cache);
  }
  return cache;
}

function markCacheChanged(client) {
  cacheVersions.set(client, (cacheVersions.get(client) || 0) + 1);
}

// Sauvegarde les salons MP modifies des bots de l'envoi et la cadence d'ouverture apprise.
// Ecriture atomique, sans jamais stocker les tokens en clair, et seulement si quelque chose a change.
function saveCache(bots) {
  if (!Array.isArray(bots) || !bots.length) return;
  const state = readPersisted();
  const savedClients = [];
  let changed = false;
  for (const bot of bots) {
    if (!bot.token) continue;
    const key = tokenKey(bot.token);
    const cache = dmCaches.get(bot.client);
    if (cache && (cacheVersions.get(bot.client) || 0) > 0) {
      const entries = new Map();
      for (const [uid, e] of cache) {
        if (entries.size >= DM_CACHE_LIMIT) break;
        entries.set(uid, e);
      }
      state.tokens.set(key, entries);
      savedClients.push(bot.client);
      changed = true;
    }
    const p = pacers.get(bot.client);
    if (p) {
      const entry = { openRps: clampOpenRps(p.openRps), throttled: !!p.openThrottled };
      const prev = state.pacing.get(key);
      if (!prev || prev.openRps !== entry.openRps || prev.throttled !== entry.throttled) {
        state.pacing.set(key, entry);
        changed = true;
      }
    }
  }
  if (!changed) return;
  const tokens = {};
  for (const [key, map] of state.tokens) {
    const entries = {};
    for (const [uid, e] of map) entries[uid] = [e.id, e.username || '', e.display || ''];
    tokens[key] = entries;
  }
  const pacing = {};
  for (const [key, e] of state.pacing) pacing[key] = { openRps: e.openRps, throttled: !!e.throttled };
  const tmp = `${CACHE_FILE}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 2, tokens, pacing }));
  fs.renameSync(tmp, CACHE_FILE);
  for (const client of savedClients) cacheVersions.set(client, 0);
}

// Cadenceur par bot : chaque requete REST (ouverture du MP + envoi) reserve sa place.
// L'ouverture de nouveaux MP a sa propre cadence (openRps) ET sa propre pause (untilOpen),
// separee de la pause d'envoi des MP (until) : un 40003 a l'ouverture ne bloque pas les MP deja en cache.
function makePacer(openRps = openRequestsPerSecond) {
  return {
    next: 0,
    until: 0,
    rps: requestsPerSecond,
    openNext: 0,
    untilOpen: 0,
    openRps: clampOpenRps(openRps),
    openBlocked: false,
    openBlockedReason: '',
    opened: 0,
    openThrottled: false,
  };
}

function pacerOf(client) {
  let state = pacers.get(client);
  if (!state) {
    state = makePacer();
    pacers.set(client, state);
  }
  return state;
}

// Remet les cadences et les pauses a leur valeur de depart au debut de chaque DMall.
// La cadence d'ouverture tient compte des limitations 40003 des DMall precedents (par token).
function resetPacer(client, token) {
  const state = makePacer(startOpenRps(token));
  pacers.set(client, state);
  return state;
}

// Reserve un creneau (message ou ouverture de MP). Retourne false si le DMall ou le bot est arrete pendant l'attente.
async function reserveSlot(pacer, state, kind = 'msg', control) {
  const key = kind === 'open' ? 'openNext' : 'next';
  const rpsKey = kind === 'open' ? 'openRps' : 'rps';
  const untilKey = kind === 'open' ? 'untilOpen' : 'until';
  while (true) {
    const now = Date.now();
    const at = Math.max(now, pacer[key], pacer[untilKey]);
    const rps = pacer[rpsKey];
    pacer[key] = rps > 0 ? at + 1000 / rps : at;
    const waitMs = at - now;
    if (waitMs > 0) await wait(state, waitMs, control);
    if (control?.stopped) return false;
    if (state?.aborted) {
      // Libere les creneaux non utilises pour un prochain DMall (la pause 429, elle, reste due).
      if (pacer[key] > Date.now()) pacer[key] = Date.now();
      return false;
    }
    // Un 429 peut avoir pose une pause pendant l'attente : on attend sa fin avant d'envoyer.
    if (Date.now() >= pacer[untilKey]) return true;
  }
}

function reserve(client, state, control) {
  return reserveSlot(pacerOf(client), state, 'msg', control);
}

function reserveOpen(client, state, control) {
  return reserveSlot(pacerOf(client), state, 'open', control);
}

// kind : 'open' (ouverture de MP seulement), 'send' (envoi de MP seulement) ou 'all' (40004).
function coolDown(client, ms, kind = 'send') {
  const state = pacerOf(client);
  const until = Date.now() + ms;
  if (kind === 'open' || kind === 'all') state.untilOpen = Math.max(state.untilOpen, until);
  if (kind === 'send' || kind === 'all') state.until = Math.max(state.until, until);
}

// Limitation spam : on ralentit l'ouverture de nouveaux MP de ce bot (et l'envoi des MP si 40004),
// sans casser le debit des MP deja ouverts quand seule l'ouverture est en cause (40003).
// La cadence d'ouverture reduite est retenue pour les DMall suivants (openThrottled).
function slowDown(client, thr) {
  const p = pacerOf(client);
  if (thr?.code === 40004) {
    p.rps = Math.max(10, Math.round(p.rps / 2));
    return;
  }
  p.openRps = Math.max(MIN_OPEN_RPS, Math.round((p.openRps / 2) * 100) / 100);
  p.openThrottled = true;
}

// Delai demande par Discord en millisecondes (0 si absent) :
// l'API renvoie rawError.retry_after en secondes ; discord.js expose retryAfter en millisecondes.
function rateLimitDelay(err) {
  const raw = err?.rawError;
  if (raw && typeof raw === 'object' && raw.retry_after !== undefined) {
    const seconds = Number(raw.retry_after);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  }
  if (typeof err?.retryAfter === 'number' && Number.isFinite(err.retryAfter) && err.retryAfter > 0) return err.retryAfter;
  const seconds = Number(err?.retry_after);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  return 0;
}

// Delai d'attente avec une petite marge pour ne pas retaper la limite juste apres la reouverture.
function retryAfterMs(err) {
  const ms = rateLimitDelay(err);
  if (!ms) return 1000;
  return Math.min(60000, Math.max(250, Math.ceil(ms) + 150));
}

// Attente annulable par .stop (state) ou par l'arret d'un bot (control).
function wait(state, ms, control) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      state?.wakes?.delete(finish);
      control?.wakes?.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    state?.wakes?.add(finish);
    control?.wakes?.add(finish);
  });
}

function wake(state) {
  if (state?.wakes) for (const fn of [...state.wakes]) fn();
}

// Controle d'un bot pendant un DMall : arret immediat (signalement spam ou pause) et attentes reveillees.
function newControl() {
  return { stopped: false, wakes: new Set(), abort: new AbortController(), failures: 0 };
}

function stopControl(control) {
  if (!control || control.stopped) return;
  control.stopped = true;
  try { control.abort?.abort(); } catch {}
  for (const fn of [...(control.wakes || [])]) {
    try { fn(); } catch {}
  }
}

// Requete REST avec delai max et annulation si le bot est arrete (evite les requetes bloquees indefiniment).
function post(client, route, body, control) {
  const ac = new AbortController();
  const stop = () => { try { ac.abort(); } catch {} };
  const signal = control?.abort?.signal;
  if (signal) {
    if (signal.aborted) stop();
    else signal.addEventListener?.('abort', stop, { once: true });
  }
  const timer = setTimeout(stop, REQUEST_TIMEOUT_MS);
  if (timer.unref) timer.unref();
  return Promise.resolve()
    .then(() => client.rest.post(route, { body, signal: ac.signal }))
    .finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', stop);
    });
}

function classify(err) {
  const code = err?.code ?? err?.rawError?.code;
  const status = err?.status ?? err?.rawError?.httpStatus;
  if (status === 429 || code === 429) return 'RATE_LIMIT';
  if (spam.throttle(err)) return 'RATE_LIMIT';
  if (spam.signal(err)) return 'SPAM';
  if (Number(code) === 50278) return 'NO_GUILD';
  if (code === 50007 || /Cannot send messages to this user/i.test(String(err?.message || ''))) return 'CLOSED';
  if (code === 50013 || status === 403) return 'BLOCKED';
  if (code === 10013 || code === 10003 || code === 50035 || status === 404 || status === 400) return 'INVALID';
  return 'ERROR';
}

function rawError(messageText, extra = {}) {
  const err = new Error(messageText);
  Object.assign(err, extra);
  return err;
}

function isNetworkError(err) {
  const msg = String(err?.message || err || '');
  const code = [err?.code, err?.rawError?.code, err?.cause?.code].filter(Boolean).join(' ');
  return /fetch failed|network|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR|socket hang up|timeout|aborted/i.test(msg)
    || /ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR/i.test(code);
}

async function openDM(client, id, state, control) {
  const cache = cacheOf(client);
  const cached = cache.get(id);
  if (cached) return cached;

  const pacer = pacerOf(client);
  if (pacer.openBlocked) return null;
  if (!(await reserveOpen(client, state, control))) return null;
  if (pacer.openBlocked) return null;
  if (!(await reserve(client, state, control))) return null;
  if (control?.stopped || pacer.openBlocked) return null;
  const data = await post(client, Routes.userChannels(), { recipient_id: id }, control);
  if (!data?.id) throw rawError('Canal DM introuvable', { status: 500 });
  const r = Array.isArray(data.recipients) ? data.recipients[0] : null;
  const entry = { id: data.id, username: r?.username || '', display: r?.global_name || r?.username || '' };
  if (cache.size >= DM_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(id, entry);
  markCacheChanged(client);
  pacer.opened++;
  return entry;
}

// Delai avant de retenter apres une limitation spam (40003/40004) : retry_after de Discord ou delai par defaut.
function throttleWaitMs(err, thr) {
  const ms = rateLimitDelay(err);
  const base = ms > 0 ? ms : (thr.code === 40003 ? 15000 : 30000);
  return Math.min(60000, Math.max(250, Math.ceil(base) + 150));
}

async function sendOne(client, id, doc, state, control) {
  const maxAttempts = Math.max(1, (Number(retries) || 0) + 1);
  let attempt = 0;
  let hit429 = 0;
  let hitThrottle = 0;
  let reopened = 0;
  while (true) {
    if (state?.aborted) return { ok: false, aborted: true };
    if (control?.stopped) return { ok: false, stopped: true };
    let phase = 'open';
    try {
      const channel = await openDM(client, id, state, control);
      if (!channel) {
        if (control?.stopped) return { ok: false, stopped: true };
        if (state?.aborted) return { ok: false, aborted: true };
        const p = pacerOf(client);
        if (p.openBlocked) {
          return { ok: false, reason: 'RATE_LIMIT', pauseOpen: true, flagReason: p.openBlockedReason || 'ouverture des MP en pause' };
        }
        return { ok: false, aborted: true };
      }
      phase = 'send';
      const x = message.vars(id, { username: channel.username, displayName: channel.display });
      const rendered = message.renderMessage(doc, x);
      const allowed_mentions = rendered.mention ? { parse: ['users'], users: [x.id] } : { parse: [] };
      try {
        if (!(await reserve(client, state, control))) {
          if (control?.stopped) return { ok: false, stopped: true };
          return { ok: false, aborted: true };
        }
        if (control?.stopped) return { ok: false, stopped: true };
        await post(client, Routes.channelMessages(channel.id), { ...rendered.body, allowed_mentions }, control);
        return { ok: true };
      } catch (err) {
        // Salon DM supprime / invalide : on purge le cache et on reouvre une fois.
        if (Number(err?.code) === 10003) {
          cacheOf(client).delete(id);
          markCacheChanged(client);
          if (reopened < 1 && !state?.aborted && !control?.stopped) {
            reopened++;
            continue;
          }
        }
        throw err;
      }
    } catch (err) {
      if (state?.aborted) return { ok: false, aborted: true };
      if (control?.stopped) return { ok: false, stopped: true };
      const httpStatus = Number(err?.status ?? err?.rawError?.httpStatus ?? 0);
      const code = Number(err?.code ?? err?.rawError?.code);
      // Limitation temporaire liee au spam (40003/40004) : pause + ralentissement, pas de signalement.
      const thr = spam.throttle(err);
      if (thr) {
        // 40003 = ouverture de MP trop rapide : ne bloque QUE les ouvertures (les MP en cache continuent).
        // 40004 = envoi temporairement desactive : bloque l'envoi du bot.
        const scope = thr.code === 40004 ? 'send' : 'open';
        const waitMs = throttleWaitMs(err, thr);
        coolDown(client, waitMs, scope === 'open' ? 'open' : 'all');
        slowDown(client, thr);
        hitThrottle++;
        if (hitThrottle <= (scope === 'open' ? MAX_OPEN_THROTTLE_RETRIES : MAX_THROTTLE_RETRIES)) {
          await wait(state, waitMs, control);
          if (state?.aborted) return { ok: false, aborted: true };
          if (control?.stopped) return { ok: false, stopped: true };
          continue;
        }
        const codeOut = Number.isFinite(code) && code ? code : thr.code;
        const msgOut = String(err?.message ?? thr.reason).slice(0, 120);
        if (scope === 'open') {
          // Discord limite l'ouverture des MP de ce bot : on coupe seulement les ouvertures pour ce DMall,
          // il continue d'envoyer aux MP deja en cache et reste utilisable au prochain DMall.
          const p = pacerOf(client);
          p.openBlocked = true;
          if (!p.openBlockedReason) p.openBlockedReason = `${thr.reason}, ouvertures en pause`;
          return { ok: false, reason: 'RATE_LIMIT', pauseOpen: true, flagReason: p.openBlockedReason, code: codeOut, message: msgOut };
        }
        // Envoi temporairement desactive : on met le bot en pause pour ce DMall (pas de blocage permanent).
        return {
          ok: false,
          reason: 'RATE_LIMIT',
          pauseBot: true,
          flagReason: `${thr.reason}, bot mis en pause`,
          code: codeOut,
          message: msgOut,
        };
      }
      // Bot signale spam / bloque par Discord : on arrete ses envois tout de suite.
      const flag = spam.signal(err);
      if (flag) {
        return {
          ok: false,
          reason: 'SPAM',
          spam: true,
          code: Number.isFinite(code) && code ? code : (flag.code ?? httpStatus),
          flagReason: flag.reason,
          message: String(err?.message ?? '').slice(0, 120),
        };
      }
      const rateLimited =
        httpStatus === 429 || code === 429 || String(err?.name || '').startsWith('RateLimitError') || rateLimitDelay(err) > 0;
      if (rateLimited && !state?.aborted && !control?.stopped) {
        // Pause du bot : l'ouverture d'un MP ne bloque que les ouvertures, l'envoi ne bloque que les envois.
        const waitMs = retryAfterMs(err);
        coolDown(client, waitMs, phase === 'open' ? 'open' : 'send');
        if (hit429 < MAX_429_RETRIES) {
          hit429++;
          await wait(state, waitMs, control);
          if (state?.aborted) return { ok: false, aborted: true };
          if (control?.stopped) return { ok: false, stopped: true };
          continue;
        }
      }
      const transient = !rateLimited && (httpStatus >= 500 || isNetworkError(err));
      if (transient && attempt < maxAttempts - 1 && !state?.aborted && !control?.stopped) {
        attempt++;
        await wait(state, 250 * 2 ** (attempt - 1) + Math.random() * 100, control);
        if (state?.aborted) return { ok: false, aborted: true };
        if (control?.stopped) return { ok: false, stopped: true };
        continue;
      }
      return {
        ok: false,
        reason: classify(err),
        code: err?.code ?? err?.status ?? null,
        message: String(err?.message ?? '').slice(0, 120),
      };
    }
  }
}

function emptyStats(total) {
  return {
    total,
    sent: 0,
    failed: 0,
    processed: 0,
    skipped: 0,
    closedSkipped: 0,
    errors: { CLOSED: 0, NO_GUILD: 0, BLOCKED: 0, INVALID: 0, RATE_LIMIT: 0, SPAM: 0, ERROR: 0 },
    noBot: 0,
    failures: [],
    spam: [],
    paused: [],
    openPaused: [],
    stoppedBySpam: false,
    aborted: false,
    startedAt: Date.now(),
  };
}

const REASON_LABELS = {
  CLOSED: 'MP fermés ou bot bloqué',
  NO_GUILD: 'pas de serveur en commun avec le bot',
  BLOCKED: 'refusé par Discord (403)',
  INVALID: 'message invalide ou destinataire inconnu',
  RATE_LIMIT: 'limite de débit Discord',
  SPAM: 'signalé spam',
  ERROR: 'erreur Discord',
};

function failureLabel(reason) {
  return REASON_LABELS[reason] || String(reason || 'erreur');
}

// Message clair quand aucun envoi n'a reussi (au lieu d'un bilan muet a 0 envoye).
function failureSummary(stats) {
  let topReason = 'ERROR';
  let topCount = 0;
  for (const [reason, n] of Object.entries(stats.errors || {})) {
    if (reason !== 'SPAM' && n > topCount) {
      topReason = reason;
      topCount = n;
    }
  }
  const sample = (stats.failures || []).find((f) => f.reason === topReason) || (stats.failures || [])[0] || {};
  const codeText = sample.code ? ` (code ${sample.code})` : '';
  const detail = sample.message ? `\n-# ${String(sample.message).slice(0, 120)}` : '';
  return (
    `Aucun message n'a pu être envoyé (${stats.failed} échec${stats.failed > 1 ? 's' : ''}).\n` +
    `**Cause la plus fréquente** : ${failureLabel(topReason)}${codeText} — ${topCount} fois.${detail}\n` +
    "-# Vérifie le message et l'état des bots avant de relancer."
  );
}

// Bots connectes du membre (ses tokens en ligne).
function onlineBots(userId) {
  const tokens = senders.rawTokens(userId);
  const infos = senders.list(userId);
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const info = infos[i];
    if (info && !info.flagged && info.state === 'online' && info.client) out.push({ token: tokens[i], client: info.client, name: info.name });
  }
  return out;
}

// Attend qu'au moins un bot soit connecte si des connexions sont en cours (max 15 s).
async function waitOnlineBots(userId) {
  let bots = onlineBots(userId);
  if (bots.length) return bots;
  const pending = () => senders.list(userId).some((info) => info && info.state === 'connecting');
  if (!pending()) return bots;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await sleep(250);
    bots = onlineBots(userId);
    if (bots.length) return bots;
    if (!pending()) break;
  }
  return bots;
}

// Envoie doc a tous les membres : melange puis repartition equitable entre les bots connectes.
// Les membres qui ont fait .dm off sont exclus avant le comptage (ils ne comptent pas comme non traites).
async function run({ userId, doc, members, state, onTick, guilds }) {
  const allowed = (Array.isArray(members) ? members : []).filter((id) => !optout.isOptedOut(id));
  // Membres dont les MP sont fermes recemment : ignores pour ne pas refaire echouer l'envoi a chaque DMall.
  const closedSet = closedDm.setOf(userId);
  const targets = closedSet.size ? allowed.filter((id) => !closedSet.has(id)) : allowed;
  const stats = emptyStats(targets.length);
  stats.closedSkipped = allowed.length - targets.length;
  const t0 = Date.now();
  const bots = await waitOnlineBots(userId);
  if (!bots.length) return { error: 'Aucun bot connecté.' };
  for (const bot of bots) {
    cacheOf(bot.client, bot.token);
    resetPacer(bot.client, bot.token);
  }
  const connect = (Date.now() - t0) / 1000;

  const shuffled = [...targets];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // Un bot ne peut ouvrir un MP qu'avec un membre avec qui il partage un serveur.
  // Si le panel fournit les serveurs cibles, chaque cible n'est confiee qu'aux bots presents dans un de ces
  // serveurs : les autres bots ne perdent pas d'envois en 50007/50278 (MP fermes / pas de serveur en commun).
  const guildMap = guilds instanceof Map ? guilds : (guilds && typeof guilds === 'object' ? new Map(Object.entries(guilds)) : null);
  let eligibleOf = null;
  if (guildMap && guildMap.size) {
    eligibleOf = new Map();
    const targetSet = new Set(shuffled);
    for (const [gid, g] of guildMap) {
      const ids = Array.isArray(g?.ids) ? g.ids : [];
      if (!ids.length) continue;
      const present = [];
      bots.forEach((bot, b) => {
        const cache = bot.client?.guilds?.cache;
        if (cache && typeof cache.has === 'function' && cache.has(gid)) present.push(b);
      });
      if (!present.length) continue;
      for (const id of ids) {
        if (!targetSet.has(id)) continue;
        let set = eligibleOf.get(id);
        if (!set) { set = new Set(); eligibleOf.set(id, set); }
        for (const b of present) set.add(b);
      }
    }
  }

  // Cibles deja en cache chez un bot eligible (MP deja ouverts) : il les envoie en priorite, sans ouvrir de nouveau MP.
  // Les autres cibles vont dans une file partagee : chaque bot y prend la premiere cible qu'il a le droit d'ouvrir.
  // item = { id, owners } ; owners = Set des index de bots autorises (null = tous les bots).
  const owns = bots.map(() => []);
  const botCaches = bots.map((bot) => cacheOf(bot.client));
  const shared = [];
  const sharedHint = bots.map(() => 0);
  const hasTarget = bots.map(() => false);
  for (const id of shuffled) {
    const eligible = eligibleOf ? eligibleOf.get(id) : null;
    if (eligibleOf && (!eligible || !eligible.size)) {
      stats.noBot++;
      continue;
    }
    const owners = eligible ? new Set(eligible) : null;
    const item = { id, owners };
    const cachedOwners = [];
    bots.forEach((bot, b) => {
      if (owners && !owners.has(b)) return;
      if (botCaches[b].has(id)) cachedOwners.push(b);
    });
    if (cachedOwners.length) {
      let pick = cachedOwners[0];
      for (const b of cachedOwners) if (owns[b].length < owns[pick].length) pick = b;
      owns[pick].push(item);
      hasTarget[pick] = true;
    } else {
      shared.push(item);
      if (owners) for (const b of owners) hasTarget[b] = true;
      else bots.forEach((_, i) => { hasTarget[i] = true; });
    }
  }
  const usableBots = hasTarget.filter(Boolean).length;
  const ownCursor = bots.map(() => 0);
  let inFlight = 0;
  // Un worker attend par bot : on ne reveille que les bots concernes par une cible remise en file
  // (evite de reveiller tous les workers a chaque envoi).
  const waiters = bots.map(() => new Set());
  const wakeBot = (b) => {
    for (const fn of [...waiters[b]]) fn();
  };
  const wakeAll = () => {
    for (let b = 0; b < waiters.length; b++) wakeBot(b);
  };
  const wakeItem = (item) => {
    if (!item) return;
    if (item.owners) for (const b of item.owners) wakeBot(b);
    else for (let b = 0; b < waiters.length; b++) wakeBot(b);
  };
  // Un worker sans cible libre attend qu'une cible soit remise en file ou que les envois en cours finissent.
  const waitWork = (b, control) => new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      waiters[b].delete(done);
      control?.wakes?.delete(done);
      state?.wakes?.delete(done);
      resolve();
    };
    waiters[b].add(done);
    control?.wakes?.add(done);
    state?.wakes?.add(done);
  });
  // Chaque bot avance son propre curseur : il prend la premiere cible libre qu'il a le droit d'ouvrir.
  const claimShared = (b) => {
    while (sharedHint[b] < shared.length) {
      const i = sharedHint[b]++;
      const item = shared[i];
      if (!item) continue;
      if (!item.owners || item.owners.has(b)) {
        shared[i] = null;
        return item;
      }
    }
    return null;
  };
  const requeue = (item) => {
    if (!item) return;
    shared.push({ id: item.id, owners: item.owners });
    wakeItem(item);
  };

  const disabled = bots.map(() => false);
  const stopKinds = bots.map(() => '');
  const openPausedSeen = bots.map(() => false);
  const controls = bots.map(() => newControl());
  let activeBots = bots.length;
  const newlyClosed = [];

  // Ouverture des nouveaux MP coupee pour ce bot (40003) : il continue ses MP deja en cache.
  const markOpenPaused = (b, res) => {
    const p = pacerOf(bots[b].client);
    if (!p.openBlocked) {
      p.openBlocked = true;
      if (!p.openBlockedReason) p.openBlockedReason = res?.flagReason || 'ouverture des MP en pause';
    }
    if (!openPausedSeen[b]) {
      openPausedSeen[b] = true;
      stats.openPaused.push({ name: bots[b].name || 'bot', reason: p.openBlockedReason });
    }
    wakeBot(b);
  };

  // kind = 'spam' (bot signale spam, blocage permanent) ou 'pause' (limite/erreurs, pour ce DMall seulement).
  const stopBot = (b, kind, res) => {
    if (disabled[b]) return;
    disabled[b] = true;
    stopKinds[b] = kind;
    activeBots--;
    const bot = bots[b];
    stopControl(controls[b]);
    // Les cibles en cache non encore envoyees par ce bot repartent vers les autres bots.
    if (ownCursor[b] < owns[b].length) {
      const rest = owns[b].slice(ownCursor[b]);
      ownCursor[b] = owns[b].length;
      for (const item of rest) {
        shared.push(item);
        wakeItem(item);
      }
    }
    wakeBot(b);
    const name = bot.name || 'bot';
    const reason = res?.flagReason || (kind === 'spam' ? 'signalé comme spam' : 'erreurs répétées');
    if (kind === 'spam') {
      stats.spam.push({ name, reason });
      try {
        senders.flag(bot.token, reason, res?.code ?? null, bot.name);
      } catch (e) {
        console.error('[dmall] signalement spam impossible :', e.message);
      }
    } else {
      stats.paused.push({ name, reason });
    }
  };

  const perBot = Math.max(1, Math.min(Number(concurrency), 32));
  const workersPerBot = Math.max(1, Math.min(perBot, Math.ceil(targets.length / Math.max(1, usableBots || bots.length)) || 1));
  const tasks = bots.map(async (bot, b) => {
    if (!hasTarget[b]) return;
    const control = controls[b];
    const worker = async () => {
      // try/finally : au depart du worker, reveille les autres s'il ne reste aucun envoi en cours.
      try {
      while (true) {
        if (state?.aborted) {
          stats.aborted = true;
          wakeAll();
          return;
        }
        // Bot signale ou en pause : il n'envoie plus rien, ses cibles passent aux autres bots.
        if (disabled[b]) return;
        // Priorite aux cibles dont ce bot a deja le salon MP en cache (aucune ouverture necessaire).
        const own = owns[b];
        let item = ownCursor[b] < own.length ? own[ownCursor[b]++] : null;
        if (!item) {
          if (pacerOf(bot.client).openBlocked) return;
          item = claimShared(b);
        }
        if (!item) {
          // File vide : on attend qu'un autre bot remette une cible ou termine ses envois en cours.
          if (activeBots === 0 || inFlight === 0) return;
          await waitWork(b, control);
          continue;
        }
        const id = item.id;
        inFlight++;
        let res;
        try {
          res = await sendOne(bot.client, id, doc, state, control);
        } catch (err) {
          console.error('[dmall] erreur envoi :', err?.message || err);
          res = { ok: false, reason: classify(err), code: err?.code ?? null, message: String(err?.message || '').slice(0, 120) };
        } finally {
          inFlight--;
        }
        if (res.aborted) {
          stats.aborted = true;
          wakeAll();
          return;
        }
        if (res.stopped) {
          // Bot arrete pendant l'envoi : la cible n'est pas perdue, un autre bot la reprend.
          requeue(item);
          return;
        }
        if (res.spam) {
          stopBot(b, 'spam', res);
          requeue(item);
          onTick?.(stats);
          return;
        }
        if (res.pauseOpen) {
          // Ouvertures coupees pour ce bot : la cible repart vers un autre bot, ce bot finit ses MP en cache.
          markOpenPaused(b, res);
          requeue(item);
          onTick?.(stats);
          continue;
        }
        if (res.pauseBot) {
          stopBot(b, 'pause', res);
          requeue(item);
          onTick?.(stats);
          return;
        }
        stats.processed++;
        if (res.ok) {
          stats.sent++;
          control.failures = 0;
        } else {
          stats.failed++;
          stats.errors[res.reason] = (stats.errors[res.reason] ?? 0) + 1;
          if (stats.failures.length < 50) {
            stats.failures.push({ id, reason: res.reason, code: res.code ?? null, message: res.message ?? '' });
          }
          control.failures++;
          // MP fermes : on retient la cible pour ne pas la retenter aux DMall suivants.
          if (res.reason === 'CLOSED') newlyClosed.push(id);
          // Echecs a repetition sans aucun succes : on arrete ce bot au lieu de taper Discord en boucle.
          if (control.failures >= FAILURE_STREAK_LIMIT) {
            stopBot(b, 'pause', {
              flagReason: `échecs répétés : ${failureLabel(res.reason)}${res.code ? ` (code ${res.code})` : ''}`,
            });
            onTick?.(stats);
            return;
          }
        }
        onTick?.(stats);
        if (delay > 0 && !state?.aborted && !disabled[b]) await sleep(delay);
      }
      } finally {
        // Au depart du dernier envoi en cours, on reveille les workers en attente pour qu'ils voient la file vide.
        if (inFlight === 0) wakeAll();
      }
    };
    await Promise.all(Array.from({ length: workersPerBot }, () => worker()));
  });
  await Promise.all(tasks);

  if (state?.aborted) stats.aborted = true;
  stats.skipped = Math.max(0, targets.length - stats.sent - stats.failed - stats.noBot);
  // Tous les bots utiles ont ete signales spam : les cibles restantes ne seront pas envoyees.
  stats.stoppedBySpam = stats.spam.length > 0 && stopKinds.every((k, b) => !hasTarget[b] || k === 'spam') && stats.skipped > 0;
  stats.duration = (Date.now() - stats.startedAt) / 1000;
  try {
    saveCache(bots);
  } catch (e) {
    console.error('[dmall] cache MP non sauvegardé :', e?.message || e);
  }
  if (newlyClosed.length) {
    try {
      closedDm.addMany(userId, newlyClosed);
      closedDm.save();
    } catch (e) {
      console.error('[dmall] MP fermés non sauvegardés :', e?.message || e);
    }
  }

  // Journal des echecs : utile pour comprendre un envoi bloque.
  if (stats.failed || stats.spam.length || stats.paused.length || stats.openPaused.length || stats.noBot) {
    const counts = Object.entries(stats.errors).filter(([, n]) => n > 0).map(([k, n]) => `${k}=${n}`).join(' ');
    console.error(
      `[dmall] fin : ${stats.sent} envoyé(s), ${stats.failed} échec(s) [${counts || 'aucun'}]` +
        (stats.spam.length ? ` · signalés spam : ${stats.spam.map((s) => s.name).join(', ')}` : '') +
        (stats.paused.length ? ` · en pause : ${stats.paused.map((s) => s.name).join(', ')}` : '') +
        (stats.openPaused.length ? ` · ouvertures en pause : ${stats.openPaused.map((s) => s.name).join(', ')}` : '') +
        (stats.noBot ? ` · sans bot dans le serveur : ${stats.noBot}` : '')
    );
    for (const f of stats.failures.slice(0, 3)) {
      console.error(`[dmall] exemple d'échec : ${f.reason} ${f.code ?? ''} ${f.message || ''}`.trim());
    }
  }

  const out = { ...stats, connect, send: Math.max(0, stats.duration - connect), duration: stats.duration, bots: usableBots };
  // Aucun envoi reussi : on affiche la cause au lieu d'un bilan muet a 0 envoye.
  if (stats.sent === 0 && !stats.aborted && stats.spam.length === 0) {
    if (stats.failed > 0) return { ...out, error: failureSummary(stats) };
    if (stats.paused.length > 0) {
      const names = stats.paused.map((p) => `${p.name} (${p.reason})`).join(' · ');
      return { ...out, error: `Aucun message n'a pu être envoyé.\n**Bots mis en pause** : ${names}` };
    }
    if (stats.openPaused.length > 0) {
      const names = stats.openPaused.map((p) => `${p.name} (${p.reason})`).join(' · ');
      return { ...out, error: `Aucun message n'a pu être envoyé.\n**Ouvertures en pause** : ${names}` };
    }
    if (stats.noBot > 0) {
      return { ...out, error: `Aucun bot connecté n'est membre des serveurs sélectionnés (${stats.noBot} cible(s) inaccessible(s)).\n-# Ajoute au moins un bot dans ces serveurs puis relance.` };
    }
  }
  return out;
}

function progressPanel(stats, footer) {
  const done = stats.sent + stats.failed;
  const total = stats.total;
  const percent = total > 0 ? ((done / total) * 100).toFixed(1) : '0.0';
  const elapsed = Math.max(0.001, (Date.now() - stats.startedAt) / 1000);
  const rest = Math.max(0, total - done);
  const speed = done > 0 ? (done / elapsed).toFixed(1) : '0.0';
  const eta = done > 0 && rest > 0 ? `\n**Restant estimé** : \`~${(rest / (done / elapsed)).toFixed(1)}s\`` : '';

  return panel(
    [
      tb('## ***〃 Progression du DMall***'),
      tb(`\`${bar(done, total)}\` **${percent}%**`),
      sep(),
      tb(
        `**Envoyés** : \`${stats.sent}\`\n` +
          `**Échoués** : \`${stats.failed}\`\n` +
          `**Restants** : \`${rest}\`` +
          (stats.spam?.length ? `\n**Bots signalés spam** : \`${stats.spam.length}\`` : '') +
          (stats.paused?.length ? `\n**Bots mis en pause** : \`${stats.paused.length}\`` : '') +
          (stats.openPaused?.length ? `\n**Ouvertures en pause** : \`${stats.openPaused.length}\`` : '')
      ),
      sep(),
      tb(
        `**Vitesse** : \`${speed} MP/s\`\n` +
          `**Écoulé** : \`${elapsed.toFixed(1)}s\`` +
          eta
      ),
      sep(),
      tb(`-# ${footer}`),
    ],
    gold,
  );
}

function resultPanel(r, footer) {
  const done = r.sent + r.failed;
  const rate = done > 0 ? ((r.sent / done) * 100).toFixed(2) : '0.00';
  const col = r.stoppedBySpam ? red : (r.sent >= r.failed ? green : red);
  const duration = Number(r.duration ?? 0);
  const speed = duration > 0 ? (r.sent / duration).toFixed(1) : '0.0';
  const title = r.stoppedBySpam
    ? '## ***〃 DMall Arrêté (spam)***'
    : r.aborted
      ? '## ***〃 DMall Annulé***'
      : '## ***〃 DMall Terminé***';

  const blocks = [
    tb(title),
    sep(),
    tb(
      `**Envoyés** : \`${r.sent}\`\n` +
        `**Échoués** : \`${r.failed}\`\n` +
        `**Réussite** : \`${rate}%\`\n` +
        `**Vitesse moyenne** : \`${speed} MP/s\``
    ),
  ];

  const extra = [];
  if (r.skipped > 0) extra.push(`**Non traités${r.aborted ? ' (arrêt)' : ''}** : \`${r.skipped}\``);
  if (r.noBot > 0) extra.push(`**Sans bot dans le serveur** : \`${r.noBot}\`\n-# Ces membres n'ont aucun bot connecté en commun avec leur serveur : ajoute un bot dans ce serveur.`);
  if (r.closedSkipped > 0) {
    const days = Math.round(closedDm.TTL_MS / 86400000);
    extra.push(`**MP fermés ignorés** : \`${r.closedSkipped}\`\n-# Membres dont les MP étaient fermés lors d'un envoi précédent : ils ne sont plus réessayés (${days} jours).`);
  }
  if (r.failed > 0) {
    const parts = [];
    if (r.errors.CLOSED) parts.push(`${r.errors.CLOSED} MP fermés`);
    if (r.errors.NO_GUILD) parts.push(`${r.errors.NO_GUILD} sans serveur commun`);
    if (r.errors.BLOCKED) parts.push(`${r.errors.BLOCKED} bloqués`);
    if (r.errors.INVALID) parts.push(`${r.errors.INVALID} inconnus`);
    if (r.errors.RATE_LIMIT) parts.push(`${r.errors.RATE_LIMIT} rate-limit`);
    if (r.errors.ERROR) parts.push(`${r.errors.ERROR} erreurs`);
    if (parts.length) extra.push(`**Détail** : ${parts.join(' · ')}`);
  }
  if (Array.isArray(r.spam) && r.spam.length) {
    const names = r.spam.slice(0, 5).map((s) => `${String(s.name || 'bot').slice(0, 40)} (${String(s.reason || 'signalé comme spam').slice(0, 80)})`).join(' · ');
    const more = r.spam.length > 5 ? ` +${r.spam.length - 5}` : '';
    extra.push(`**Bots signalés spam** : ${names}${more}\n-# Désactivés : Discord les a bloqués (quarantaine anti-spam d'un bot, token...). Vérifie le bot dans le portail développeur Discord, puis réactive-le dans le panneau.`);
  }
  if (Array.isArray(r.paused) && r.paused.length) {
    const names = r.paused.slice(0, 5).map((s) => `${String(s.name || 'bot').slice(0, 40)} (${String(s.reason || 'erreur').slice(0, 80)})`).join(' · ');
    const more = r.paused.length > 5 ? ` +${r.paused.length - 5}` : '';
    extra.push(`**Bots mis en pause** : ${names}${more}\n-# Pause pour ce DMall seulement : ils restent utilisables au prochain envoi.`);
  }
  if (Array.isArray(r.openPaused) && r.openPaused.length) {
    const names = r.openPaused.slice(0, 5).map((s) => `${String(s.name || 'bot').slice(0, 40)} (${String(s.reason || 'limite').slice(0, 80)})`).join(' · ');
    const more = r.openPaused.length > 5 ? ` +${r.openPaused.length - 5}` : '';
    extra.push(`**Ouvertures en pause** : ${names}${more}\n-# Nouveaux MP bloqués par Discord : ces bots envoient encore aux MP déjà ouverts ; relance plus tard ou ajoute des tokens pour les autres.`);
  }
  if (r.stoppedBySpam) extra.push('**Tous les bots sont signalés spam** : envoi arrêté.');
  if (extra.length) blocks.push(sep(), tb(extra.join('\n')));

  blocks.push(sep());
  blocks.push(tb(`**Débit** : \`${Number(r.bots ?? 0)}\` bot(s) · \`${concurrency}\` worker(s)/bot`));
  blocks.push(
    tb(
      `**Total** : \`${duration.toFixed(2)}s\`\n` +
        `**Connexion** : \`${Number(r.connect ?? 0).toFixed(2)}s\`\n` +
        `**Envoi** : \`${Number(r.send ?? 0).toFixed(2)}s\``
    )
  );
  blocks.push(sep(), tb(`-# ${footer}`));

  return panel(blocks, col);
}

function errorPanel(messageText, footer) {
  return panel([tb('## ***〃 Erreur***'), sep(), tb(String(messageText)), sep(), tb(`-# ${footer}`)], red);
}

module.exports = {
  concurrency,
  delay,
  requestsPerSecond,
  openRequestsPerSecond,
  MIN_OPEN_RPS,
  OPEN_RPS_STEP,
  retries,
  MAX_429_RETRIES,
  MAX_THROTTLE_RETRIES,
  MAX_OPEN_THROTTLE_RETRIES,
  FAILURE_STREAK_LIMIT,
  progressInterval,
  sleep,
  pacerOf,
  resetPacer,
  slowDown,
  saveCache,
  classify,
  isNetworkError,
  emptyStats,
  failureLabel,
  failureSummary,
  onlineBots,
  waitOnlineBots,
  sendOne,
  run,
  progressPanel,
  resultPanel,
  errorPanel,
  wake,
};
