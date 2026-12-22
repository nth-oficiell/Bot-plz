const { Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const botconfig = require('./botconfig');
const senders = require('./senders');
const optout = require('./optout');
const spam = require('./spam');
const message = require('./message');
const { tb, sep, panel, bar, green, red, gold } = require('./ui');

// Moteur d'envoi et panneaux de progression / resultat du Multibot (fichier d'origine, sans emoji).
const concurrency = 12;          // envois en parallele par bot (garde la cadence saturee malgre la latence)
const delay = 0;                 // delai (ms) entre deux MP pour un meme bot (0 = turbo)
const requestsPerSecond = 45;    // debit max de requetes REST par bot (Discord : 50/s global)
const openRequestsPerSecond = 2; // ouverture de nouveaux MP par bot (trop rapide = 40003 puis quarantaine anti-spam)
const newDMPerRun = Math.max(1, Math.trunc(Number(process.env.DMALL_NEW_DM_LIMIT)) || 20); // nouveaux MP max par bot et par DMall (Discord quarantaine vers ~30-40)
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
const pacers = new WeakMap();
const clientTokens = new WeakMap();
// Salons MP connus sauvegardes sur disque (par token hashe) : un MP deja ouvert n'est pas rouvert au prochain envoi.
const CACHE_FILE = path.join(botconfig.dataDir(), 'dmcache.json');
let persistedCaches = null;

function tokenKey(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 16);
}

function readCacheFile() {
  if (persistedCaches) return persistedCaches;
  persistedCaches = new Map();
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
      if (map.size) persistedCaches.set(key, map);
    }
  } catch {}
  return persistedCaches;
}

function cacheOf(client, token) {
  if (token) clientTokens.set(client, token);
  let cache = dmCaches.get(client);
  if (!cache) {
    cache = new Map();
    const tk = clientTokens.get(client);
    if (tk) {
      const saved = readCacheFile().get(tokenKey(tk));
      if (saved) for (const [uid, entry] of saved) { if (cache.size >= DM_CACHE_LIMIT) break; cache.set(uid, entry); }
    }
    dmCaches.set(client, cache);
  }
  return cache;
}

// Sauvegarde les salons MP des bots de l'envoi (ecriture atomique, sans jamais stocker les tokens en clair).
function saveCache(bots) {
  if (!Array.isArray(bots) || !bots.length) return;
  const all = readCacheFile();
  let changed = false;
  for (const bot of bots) {
    const cache = dmCaches.get(bot.client);
    if (!bot.token || !cache) continue;
    const entries = new Map();
    for (const [uid, e] of cache) {
      if (entries.size >= DM_CACHE_LIMIT) break;
      entries.set(uid, e);
    }
    all.set(tokenKey(bot.token), entries);
    changed = true;
  }
  if (!changed) return;
  const tokens = {};
  for (const [key, map] of all) {
    const entries = {};
    for (const [uid, e] of map) entries[uid] = [e.id, e.username || '', e.display || ''];
    tokens[key] = entries;
  }
  const tmp = `${CACHE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, tokens }));
  fs.renameSync(tmp, CACHE_FILE);
}

// Cadenceur par bot : chaque requete REST (ouverture du MP + envoi) reserve sa place.
// L'ouverture de nouveaux MP a sa propre cadence (openRps) ET sa propre pause (untilOpen),
// separee de la pause d'envoi des MP (until) : un 40003 a l'ouverture ne bloque pas les MP deja en cache.
function makePacer() {
  return {
    next: 0,
    until: 0,
    rps: requestsPerSecond,
    openNext: 0,
    untilOpen: 0,
    openRps: openRequestsPerSecond,
    openBlocked: false,
    openBlockedReason: '',
    opened: 0,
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
function resetPacer(client) {
  const state = makePacer();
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
function slowDown(client, thr) {
  const p = pacerOf(client);
  p.openRps = Math.max(0.5, Math.round((p.openRps / 2) * 100) / 100);
  if (thr?.code === 40004) p.rps = Math.max(10, Math.round(p.rps / 2));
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
  if (code === 50007 || Number(code) === 50278 || /Cannot send messages to this user/i.test(String(err?.message || ''))) return 'CLOSED';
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
  // Plafond de nouveaux MP par bot et par DMall : Discord quarantaine les comptes qui ouvrent trop de MP.
  const capReached = () => {
    if (pacer.opened < newDMPerRun) return false;
    pacer.openBlocked = true;
    if (!pacer.openBlockedReason) pacer.openBlockedReason = `limite anti-spam : ${newDMPerRun} nouveaux MP par bot et par DMall`;
    return true;
  };
  if (pacer.openBlocked || capReached()) return null;
  if (!(await reserveOpen(client, state, control))) return null;
  if (pacer.openBlocked || capReached()) return null;
  if (!(await reserve(client, state, control))) return null;
  if (control?.stopped || pacer.openBlocked || capReached()) return null;
  const data = await post(client, Routes.userChannels(), { recipient_id: id }, control);
  if (!data?.id) throw rawError('Canal DM introuvable', { status: 500 });
  const r = Array.isArray(data.recipients) ? data.recipients[0] : null;
  const entry = { id: data.id, username: r?.username || '', display: r?.global_name || r?.username || '' };
  if (cache.size >= DM_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(id, entry);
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
    errors: { CLOSED: 0, BLOCKED: 0, INVALID: 0, RATE_LIMIT: 0, SPAM: 0, ERROR: 0 },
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
async function run({ userId, doc, members, state, onTick }) {
  const targets = (Array.isArray(members) ? members : []).filter((id) => !optout.isOptedOut(id));
  const stats = emptyStats(targets.length);
  const t0 = Date.now();
  const bots = await waitOnlineBots(userId);
  if (!bots.length) return { error: 'Aucun bot connecté.' };
  for (const bot of bots) {
    cacheOf(bot.client, bot.token);
    resetPacer(bot.client);
  }
  const connect = (Date.now() - t0) / 1000;

  const shuffled = [...targets];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // Cibles deja en cache chez un bot (MP deja ouverts) : il les envoie en priorite, sans ouvrir de nouveau MP.
  // Les autres cibles vont dans une file partagee : chaque bot y prend la suivante (ouverture du MP).
  const owns = bots.map(() => []);
  const shared = [];
  for (const id of shuffled) {
    const owners = [];
    bots.forEach((bot, b) => { if (cacheOf(bot.client).has(id)) owners.push(b); });
    if (owners.length) {
      let pick = owners[0];
      for (const b of owners) if (owns[b].length < owns[pick].length) pick = b;
      owns[pick].push(id);
    } else {
      shared.push(id);
    }
  }
  const ownCursor = bots.map(() => 0);
  let sharedCursor = 0;
  let inFlight = 0;
  const waiters = new Set();
  const wakeWorkers = () => {
    for (const fn of [...waiters]) fn();
  };
  // Un worker sans cible libre attend qu'une cible soit remise en file ou que les envois en cours finissent.
  const waitWork = (control) => new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      waiters.delete(done);
      control?.wakes?.delete(done);
      state?.wakes?.delete(done);
      resolve();
    };
    waiters.add(done);
    control?.wakes?.add(done);
    state?.wakes?.add(done);
  });
  const claimShared = () => (sharedCursor < shared.length ? shared[sharedCursor++] : null);
  const requeue = (id) => {
    if (!id) return;
    shared.push(id);
    wakeWorkers();
  };

  const disabled = bots.map(() => false);
  const stopKinds = bots.map(() => '');
  const openPausedSeen = bots.map(() => false);
  const controls = bots.map(() => newControl());
  let activeBots = bots.length;

  // Ouverture des nouveaux MP coupee pour ce bot (40003 ou plafond anti-spam) : il continue ses MP deja en cache.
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
    wakeWorkers();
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
      shared.push(...owns[b].slice(ownCursor[b]));
      ownCursor[b] = owns[b].length;
    }
    wakeWorkers();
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
  const workersPerBot = Math.max(1, Math.min(perBot, Math.ceil(targets.length / Math.max(1, bots.length)) || 1));
  const tasks = bots.map(async (bot, b) => {
    const control = controls[b];
    const worker = async () => {
      // try/finally : au depart du worker, reveille les autres s'il ne reste aucun envoi en cours.
      try {
      while (true) {
        if (state?.aborted) {
          stats.aborted = true;
          wakeWorkers();
          return;
        }
        // Bot signale ou en pause : il n'envoie plus rien, ses cibles passent aux autres bots.
        if (disabled[b]) return;
        // Priorite aux cibles dont ce bot a deja le salon MP en cache (aucune ouverture necessaire).
        const own = owns[b];
        let id = ownCursor[b] < own.length ? own[ownCursor[b]++] : null;
        if (!id) {
          if (pacerOf(bot.client).openBlocked) return;
          id = claimShared();
        }
        if (!id) {
          // File vide : on attend qu'un autre bot remette une cible ou termine ses envois en cours.
          if (activeBots === 0 || inFlight === 0) return;
          await waitWork(control);
          continue;
        }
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
          wakeWorkers();
          return;
        }
        if (res.stopped) {
          // Bot arrete pendant l'envoi : la cible n'est pas perdue, un autre bot la reprend.
          requeue(id);
          return;
        }
        if (res.spam) {
          stopBot(b, 'spam', res);
          requeue(id);
          onTick?.(stats);
          return;
        }
        if (res.pauseOpen) {
          // Ouvertures coupees pour ce bot : la cible repart vers un autre bot, ce bot finit ses MP en cache.
          markOpenPaused(b, res);
          requeue(id);
          onTick?.(stats);
          continue;
        }
        if (res.pauseBot) {
          stopBot(b, 'pause', res);
          requeue(id);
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
        if (inFlight === 0) wakeWorkers();
      }
    };
    await Promise.all(Array.from({ length: workersPerBot }, () => worker()));
  });
  await Promise.all(tasks);

  if (state?.aborted) stats.aborted = true;
  stats.skipped = Math.max(0, targets.length - stats.sent - stats.failed);
  // Tous les bots ont ete signales spam : les cibles restantes ne seront pas envoyees.
  stats.stoppedBySpam = bots.length > 0 && stopKinds.every((k) => k === 'spam') && stats.skipped > 0;
  stats.duration = (Date.now() - stats.startedAt) / 1000;
  try {
    saveCache(bots);
  } catch (e) {
    console.error('[dmall] cache MP non sauvegardé :', e?.message || e);
  }

  // Journal des echecs : utile pour comprendre un envoi bloque.
  if (stats.failed || stats.spam.length || stats.paused.length || stats.openPaused.length) {
    const counts = Object.entries(stats.errors).filter(([, n]) => n > 0).map(([k, n]) => `${k}=${n}`).join(' ');
    console.error(
      `[dmall] fin : ${stats.sent} envoyé(s), ${stats.failed} échec(s) [${counts || 'aucun'}]` +
        (stats.spam.length ? ` · signalés spam : ${stats.spam.map((s) => s.name).join(', ')}` : '') +
        (stats.paused.length ? ` · en pause : ${stats.paused.map((s) => s.name).join(', ')}` : '') +
        (stats.openPaused.length ? ` · ouvertures en pause : ${stats.openPaused.map((s) => s.name).join(', ')}` : '')
    );
    for (const f of stats.failures.slice(0, 3)) {
      console.error(`[dmall] exemple d'échec : ${f.reason} ${f.code ?? ''} ${f.message || ''}`.trim());
    }
  }

  const out = { ...stats, connect, send: Math.max(0, stats.duration - connect), duration: stats.duration, bots: bots.length };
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
  if (r.failed > 0) {
    const parts = [];
    if (r.errors.CLOSED) parts.push(`${r.errors.CLOSED} MP fermés`);
    if (r.errors.BLOCKED) parts.push(`${r.errors.BLOCKED} bloqués`);
    if (r.errors.INVALID) parts.push(`${r.errors.INVALID} inconnus`);
    if (r.errors.RATE_LIMIT) parts.push(`${r.errors.RATE_LIMIT} rate-limit`);
    if (r.errors.ERROR) parts.push(`${r.errors.ERROR} erreurs`);
    if (parts.length) extra.push(`**Détail** : ${parts.join(' · ')}`);
  }
  if (Array.isArray(r.spam) && r.spam.length) {
    const names = r.spam.slice(0, 5).map((s) => `${String(s.name || 'bot').slice(0, 40)} (${String(s.reason || 'signalé comme spam').slice(0, 80)})`).join(' · ');
    const more = r.spam.length > 5 ? ` +${r.spam.length - 5}` : '';
    extra.push(`**Bots signalés spam** : ${names}${more}\n-# Désactivés : ils ne peuvent plus envoyer. Réactive-les dans le panneau une fois le problème réglé.`);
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
  newDMPerRun,
  retries,
  MAX_429_RETRIES,
  MAX_THROTTLE_RETRIES,
  MAX_OPEN_THROTTLE_RETRIES,
  FAILURE_STREAK_LIMIT,
  progressInterval,
  sleep,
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
