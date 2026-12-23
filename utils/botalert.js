// Surveillance des bots clients : previent le proprietaire en MP quand son bot tombe,
// tente de le relancer, et previent quand il est reparti.
// Un bot "doit tourner" s'il a un token et n'est ni arrete, ni suspendu, ni expire.
const { data } = require('./db');
const { text, sep, v2 } = require('./ui');

const CHECK_MS = 60 * 1000;
// Un bot connecte mais pas pret pendant 3 controles de suite est considere comme tombe.
const NOT_READY_CHECKS = 3;
// Relance automatique au plus toutes les 10 minutes par bot.
const RETRY_MS = 10 * 60 * 1000;
// Codes de fermeture Discord qui ne se reglent pas tout seuls (token, intents...).
const FATAL_CLOSE = new Set([4004, 4010, 4011, 4012, 4013, 4014]);

let clientRef = null;
let timer = null;
// id -> { since, reason, notified, lastRetry, notReady }
const state = new Map();

function shouldRun(s) {
  return !!(s && s.token && !s.expired && s.disabled !== true && !s.suspended && !(s.expiresAt && Number(s.expiresAt) <= Date.now()));
}

function enabledFor(s) {
  return s.alertDm !== false;
}

function label(s) {
  return `**${s.name || s.product}** (bot n°${s.id}, ${s.product})`;
}

function closeReason(code) {
  if (code === 4004) return 'Token invalide : il a sans doute été régénéré sur le Developer Portal.';
  if (code === 4014) return 'Intents privilégiés non activés : active Server Members Intent et Message Content Intent sur le Developer Portal.';
  if (code === 4013) return 'Intents invalides.';
  return `Connexion refusée par Discord (code ${code}).`;
}

async function dm(s, parts) {
  if (!clientRef || !s.ownerId || !enabledFor(s)) return false;
  const u = await clientRef.users.fetch(String(s.ownerId)).catch(() => null);
  if (!u) return false;
  return !!(await u.send({ ...v2(parts), allowedMentions: { parse: [] } }).catch(() => null));
}

// Le bot vient de tomber (ou n'a pas pu demarrer).
async function down(s, reason) {
  if (!s) return;
  const cur = state.get(s.id);
  if (cur?.notified) { cur.reason = reason || cur.reason; return; }
  const st = cur || { since: Date.now(), lastRetry: 0, notReady: 0 };
  st.reason = String(reason || 'Raison inconnue.').slice(0, 300);
  st.notified = true;
  state.set(s.id, st);
  await dm(s, [
    text('## Ton bot est hors ligne'),
    sep(),
    text(`${label(s)} s'est arrêté <t:${Math.floor(st.since / 1000)}:R>.\n**Raison :** ${st.reason}`),
    sep(),
    text('-# Je réessaie de le relancer toutes les 10 minutes. Tu peux aussi le redémarrer depuis le panel.'),
  ]);
}

// Le bot tourne a nouveau.
async function up(s) {
  const cur = state.get(s.id);
  state.delete(s.id);
  if (!cur?.notified) return;
  await dm(s, [
    text('## Ton bot est reparti'),
    sep(),
    text(`${label(s)} est de nouveau en ligne. Il était hors ligne depuis <t:${Math.floor(cur.since / 1000)}:R>.`),
  ]);
}

// Branche les evenements de connexion d'un client qui vient de demarrer.
function watchClient(s, client) {
  client.on('shardDisconnect', (ev) => {
    if (ev && FATAL_CLOSE.has(ev.code)) down(s, closeReason(ev.code)).catch(() => {});
  });
  client.on('invalidated', () => down(s, 'Session invalidée par Discord.').catch(() => {}));
}

async function check(runner) {
  for (const s of data.subs || []) {
    if (!shouldRun(s)) { state.delete(s.id); continue; }
    const c = runner.get(s.id);
    if (c && c.isReady?.()) {
      if (state.has(s.id)) await up(s).catch(() => {});
      continue;
    }
    if (c) {
      // Connecte mais pas pret : discord.js se reconnecte peut-etre tout seul, on attend un peu.
      const st = state.get(s.id) || { since: Date.now(), lastRetry: 0, notReady: 0 };
      st.notReady++;
      state.set(s.id, st);
      if (st.notReady < NOT_READY_CHECKS) continue;
      if (!st.notified) await down(s, st.reason || 'Le bot ne répond plus à Discord.').catch(() => {});
    } else if (!state.get(s.id)?.notified) {
      await down(s, state.get(s.id)?.reason || 'Le bot ne tourne plus.').catch(() => {});
    }
    const st = state.get(s.id);
    if (Date.now() - (st.lastRetry || 0) < RETRY_MS) continue;
    st.lastRetry = Date.now();
    const r = await runner.start(s).catch(e => ({ ok: false, error: e.message }));
    if (r.ok) await up(s).catch(() => {});
    else if (!r.superseded) st.reason = String(r.error || st.reason).slice(0, 300);
  }
}

function start(client, runner) {
  clientRef = client;
  if (timer) clearInterval(timer);
  timer = setInterval(() => check(runner).catch(e => console.error('[botalert]', e.message)), CHECK_MS);
  if (timer.unref) timer.unref();
}

module.exports = { start, watchClient, down, up, check, shouldRun, _state: state, _setClient: c => { clientRef = c; } };
