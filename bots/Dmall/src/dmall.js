const { Routes } = require('discord.js');
const senders = require('./senders');
const optout = require('./optout');
const spam = require('./spam');
const message = require('./message');
const { tb, sep, panel, bar, green, red, gold } = require('./ui');

// Moteur d'envoi et panneaux de progression / resultat du Multibot (fichier d'origine, sans emoji).
const concurrency = 12;          // envois en parallele par bot (garde la cadence saturee malgre la latence)
const delay = 0;                 // delai (ms) entre deux MP pour un meme bot (0 = turbo)
const requestsPerSecond = 45;    // debit max de requetes REST par bot (Discord : 50/s global)
const retries = 3;               // tentatives supplementaires sur 5xx / reseau
const MAX_429_RETRIES = 12;      // essais sur 429 avant d'abandonner un MP
const progressInterval = 2000;   // rafraichissement du panneau de progression (ms)
const DM_CACHE_LIMIT = 50000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Cache des salons MP par client + cadenceur (pacing) par client.
const dmCaches = new WeakMap();
const pacers = new WeakMap();

function cacheOf(client) {
  let cache = dmCaches.get(client);
  if (!cache) {
    cache = new Map();
    dmCaches.set(client, cache);
  }
  return cache;
}

// Cadenceur par bot : chaque requete REST (ouverture du MP + envoi) reserve sa place.
// Une pause partagee (until) est posee quand Discord repond 429 : tous les workers du bot attendent ensemble.
function pacerOf(client) {
  let state = pacers.get(client);
  if (!state) {
    state = { next: 0, until: 0 };
    pacers.set(client, state);
  }
  return state;
}

// Reserve un creneau de requete pour ce bot. Retourne false si le DMall est arrete pendant l'attente.
async function reserve(client, state) {
  const pacer = pacerOf(client);
  while (true) {
    const now = Date.now();
    const at = Math.max(now, pacer.next, pacer.until);
    pacer.next = requestsPerSecond > 0 ? at + 1000 / requestsPerSecond : at;
    const waitMs = at - now;
    if (waitMs > 0) await wait(state, waitMs);
    if (state?.aborted) {
      // Libere les creneaux non utilises pour un prochain DMall (la pause 429, elle, reste due).
      if (pacer.next > Date.now()) pacer.next = Date.now();
      return false;
    }
    // Un 429 peut avoir pose une pause pendant l'attente : on attend sa fin avant d'envoyer.
    if (Date.now() >= pacer.until) return true;
  }
}

function coolDown(client, ms) {
  const state = pacerOf(client);
  state.until = Math.max(state.until, Date.now() + ms);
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

// Attente annulable par .stop (reveille toutes les attentes du DMall en cours).
function wait(state, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      state?.wakes?.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    state?.wakes?.add(finish);
  });
}

function wake(state) {
  if (state?.wakes) for (const fn of [...state.wakes]) fn();
}

function classify(err) {
  const code = err?.code ?? err?.rawError?.code;
  const status = err?.status ?? err?.rawError?.httpStatus;
  if (status === 429 || code === 429) return 'RATE_LIMIT';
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

async function openDM(client, id, state) {
  const cache = cacheOf(client);
  const cached = cache.get(id);
  if (cached) return cached;

  if (!(await reserve(client, state))) return null;
  const data = await client.rest.post(Routes.userChannels(), { body: { recipient_id: id } });
  if (!data?.id) throw rawError('Canal DM introuvable', { status: 500 });
  const r = Array.isArray(data.recipients) ? data.recipients[0] : null;
  const entry = { id: data.id, username: r?.username || '', display: r?.global_name || r?.username || '' };
  if (cache.size >= DM_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(id, entry);
  return entry;
}

async function sendOne(client, id, doc, state) {
  const maxAttempts = Math.max(1, (Number(retries) || 0) + 1);
  let attempt = 0;
  let hit429 = 0;
  let reopened = 0;
  while (true) {
    if (state?.aborted) return { ok: false, aborted: true };
    try {
      const channel = await openDM(client, id, state);
      if (!channel || state?.aborted) return { ok: false, aborted: true };
      const x = message.vars(id, { username: channel.username, displayName: channel.display });
      const rendered = message.renderMessage(doc, x);
      const allowed_mentions = rendered.mention ? { parse: ['users'], users: [x.id] } : { parse: [] };
      try {
        if (!(await reserve(client, state))) return { ok: false, aborted: true };
        await client.rest.post(Routes.channelMessages(channel.id), { body: { ...rendered.body, allowed_mentions } });
        return { ok: true };
      } catch (err) {
        // Salon DM supprime / invalide : on purge le cache et on reouvre une fois.
        if (Number(err?.code) === 10003) {
          cacheOf(client).delete(id);
          if (reopened < 1 && !state?.aborted) {
            reopened++;
            continue;
          }
        }
        throw err;
      }
    } catch (err) {
      const httpStatus = Number(err?.status ?? err?.rawError?.httpStatus ?? 0);
      const code = Number(err?.code ?? err?.rawError?.code);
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
      if (rateLimited && !state?.aborted) {
        // Pause partagee : les autres workers du bot ne continuent pas a taper la limite.
        const waitMs = retryAfterMs(err);
        coolDown(client, waitMs);
        if (hit429 < MAX_429_RETRIES) {
          hit429++;
          await wait(state, waitMs);
          if (state?.aborted) return { ok: false, aborted: true };
          continue;
        }
      }
      const transient = !rateLimited && (httpStatus >= 500 || isNetworkError(err));
      if (transient && attempt < maxAttempts - 1 && !state?.aborted) {
        attempt++;
        await wait(state, 250 * 2 ** (attempt - 1) + Math.random() * 100);
        if (state?.aborted) return { ok: false, aborted: true };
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
    stoppedBySpam: false,
    aborted: false,
    startedAt: Date.now(),
  };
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
  const connect = (Date.now() - t0) / 1000;

  const shuffled = [...targets];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const groups = bots.map(() => []);
  shuffled.forEach((id, i) => groups[i % bots.length].push(id));

  const cursors = bots.map(() => 0);
  const disabled = bots.map(() => false);
  // Cibles d'un bot signale spam : reprises par les autres bots connectes.
  const backup = [];
  let backupCursor = 0;
  const nextBackup = () => (backupCursor < backup.length ? backup[backupCursor++] : null);

  const flagBot = (b, res) => {
    if (disabled[b]) return;
    disabled[b] = true;
    const bot = bots[b];
    const rest = groups[b].slice(cursors[b]);
    if (rest.length) backup.push(...rest);
    const reason = res.flagReason || 'signalé comme spam';
    stats.spam.push({ name: bot.name || 'bot', reason });
    try {
      senders.flag(bot.token, reason, res.code ?? null, bot.name);
    } catch (e) {
      console.error('[dmall] signalement spam impossible :', e.message);
    }
  };

  const perBot = Math.max(1, Math.min(Number(concurrency), 32));
  const tasks = bots.map(async (bot, b) => {
    const list = groups[b];
    const workers = Math.max(1, Math.min(perBot, list.length || 1));
    const worker = async () => {
      while (true) {
        if (state?.aborted) {
          stats.aborted = true;
          return;
        }
        // Bot signale spam : il n'envoie plus rien, ses cibles passent aux autres bots.
        if (disabled[b]) return;
        let id = null;
        if (cursors[b] < list.length) id = list[cursors[b]++];
        else id = nextBackup();
        if (!id) return;
        const res = await sendOne(bot.client, id, doc, state);
        if (res.aborted) {
          stats.aborted = true;
          return;
        }
        stats.processed++;
        if (res.ok) {
          stats.sent++;
        } else {
          stats.failed++;
          stats.errors[res.reason] = (stats.errors[res.reason] ?? 0) + 1;
          if (stats.failures.length < 50) {
            stats.failures.push({ id, reason: res.reason, code: res.code ?? null, message: res.message ?? '' });
          }
          if (res.spam) flagBot(b, res);
        }
        onTick?.(stats);
        if (delay > 0 && !state?.aborted && !disabled[b]) await sleep(delay);
      }
    };
    await Promise.all(Array.from({ length: workers }, () => worker()));
  });
  await Promise.all(tasks);

  if (state?.aborted) stats.aborted = true;
  stats.skipped = Math.max(0, targets.length - stats.sent - stats.failed);
  // Tous les bots ont ete signales spam : les cibles restantes ne seront pas envoyees.
  stats.stoppedBySpam = disabled.length > 0 && disabled.every(Boolean) && stats.skipped > 0;
  stats.duration = (Date.now() - stats.startedAt) / 1000;
  return {
    ...stats,
    connect,
    send: Math.max(0, stats.duration - connect),
    duration: stats.duration,
    bots: bots.length,
  };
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
          (stats.spam?.length ? `\n**Bots signalés spam** : \`${stats.spam.length}\`` : '')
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
  if (r.skipped > 0) extra.push(`**Non traités (arrêt)** : \`${r.skipped}\``);
  if (r.failed > 0) {
    const parts = [];
    if (r.errors.CLOSED) parts.push(`${r.errors.CLOSED} MP fermés`);
    if (r.errors.BLOCKED) parts.push(`${r.errors.BLOCKED} bloqués`);
    if (r.errors.INVALID) parts.push(`${r.errors.INVALID} inconnus`);
    if (r.errors.RATE_LIMIT) parts.push(`${r.errors.RATE_LIMIT} rate-limit`);
    if (r.errors.SPAM) parts.push(`${r.errors.SPAM} signalé(s) spam`);
    if (r.errors.ERROR) parts.push(`${r.errors.ERROR} erreurs`);
    if (parts.length) extra.push(`**Détail** : ${parts.join(' · ')}`);
  }
  if (Array.isArray(r.spam) && r.spam.length) {
    const names = r.spam.slice(0, 5).map((s) => `${String(s.name || 'bot').slice(0, 40)} (${String(s.reason || 'signalé comme spam').slice(0, 80)})`).join(' · ');
    const more = r.spam.length > 5 ? ` +${r.spam.length - 5}` : '';
    extra.push(`**Bots signalés spam** : ${names}${more}\n-# Désactivés : ils ne peuvent plus envoyer. Réactive-les dans le panneau une fois le problème réglé.`);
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
  retries,
  progressInterval,
  sleep,
  classify,
  isNetworkError,
  emptyStats,
  onlineBots,
  waitOnlineBots,
  sendOne,
  run,
  progressPanel,
  resultPanel,
  errorPanel,
  wake,
};
