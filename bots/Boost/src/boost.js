const { PermissionFlagsBits } = require('discord.js');

const API_BASE = 'https://discord.com/api/v9';
const CLIENT_VERSION = '1.0.9181';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) discord/1.0.9181 Chrome/129.0.6668.100 Electron/32.2.7 Safari/537.36';
const SUPER_PROPERTIES = Buffer.from(JSON.stringify({
  os: 'Windows',
  browser: 'Discord Client',
  release_channel: 'stable',
  client_version: CLIENT_VERSION,
  os_version: '10.0.22631',
  os_arch: 'x64',
  system_locale: 'en-US',
  has_client_mods: false,
  browser_user_agent: USER_AGENT,
  browser_version: '129.0.6668.100',
  os_sdk_version: '22621',
  client_build_number: 342251,
  native_build_number: 53994,
  client_event_source: null
})).toString('base64');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function headers(token) {
  return {
    Authorization: token,
    'Content-Type': 'application/json',
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'User-Agent': USER_AGENT,
    'X-Discord-Locale': 'en-US',
    'X-Debug-Options': 'bugReporterEnabled',
    'X-Super-Properties': SUPER_PROPERTIES,
    Origin: 'https://discord.com',
    Referer: 'https://discord.com/channels/@me'
  };
}

async function rawRequest(token, method, path, body) {
  const opts = { method, headers: headers(token), signal: AbortSignal.timeout(20000) };
  if (body !== undefined) opts.body = JSON.stringify(body);
  let res;
  try {
    res = await fetch(API_BASE + path, opts);
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { ok: false, status: 0, data: { message: timeout ? 'delai depasse' : 'connexion impossible' } };
  }
  let data = null;
  let text = '';
  try { text = await res.text(); } catch {}
  if (text) {
    try { data = JSON.parse(text); } catch { data = { message: text.replace(/\s+/g, ' ').trim().slice(0, 200) }; }
  }
  return { ok: res.ok, status: res.status, data };
}

// Gere les limites de debit Discord (429) en reessayant apres retry_after.
async function api(token, method, path, body, wait = sleep) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await rawRequest(token, method, path, body);
    if (res.status === 429) {
      const seconds = Math.min(20, Math.max(0.5, Number(res.data?.retry_after) || 1));
      await wait(seconds * 1000 + 200);
      continue;
    }
    return res;
  }
  return { ok: false, status: 429, data: { message: 'trop de requetes (limite Discord)' } };
}

function apiError(res) {
  const msg = typeof res?.data?.message === 'string' ? res.data.message.trim() : '';
  if (!res?.status) return msg || 'connexion impossible';
  if (res.status === 401) return 'token invalide';
  if (res.status === 429) return 'trop de requetes (limite Discord)';
  if (res.data?.captcha_key || /captcha/i.test(msg)) return 'captcha demande par Discord';
  if (res.status === 403) {
    if (/nitro/i.test(msg)) return 'Nitro requis';
    return msg ? `acces refuse (${msg.slice(0, 100)})` : 'acces refuse par Discord';
  }
  if (res.status === 404) return 'introuvable ou expire';
  return msg ? `${msg.slice(0, 100)} (HTTP ${res.status})` : `erreur Discord HTTP ${res.status}`;
}

function extractInviteCode(input) {
  const raw = String(input || '').trim();
  const m = raw.match(/(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.gg|discord\.me)\/([A-Za-z0-9-]+)/i);
  if (m) return m[1];
  if (/^\d{16,20}$/.test(raw)) return null;
  if (/^[A-Za-z0-9-]{2,32}$/.test(raw)) return raw;
  return null;
}

function canCreateInvite(channel, user) {
  try { return !!channel?.permissionsFor?.(user)?.has?.(PermissionFlagsBits.CreateInstantInvite); } catch { return false; }
}

// Accepte un lien/code d'invitation ou un ID de serveur.
// Avec un ID, cree une invitation avec le bot s'il est dans le serveur (et a la permission).
async function resolveTarget(client, input) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Serveur manquant.');
  const code = extractInviteCode(raw);
  if (code) {
    let inv = null;
    try { inv = await client.fetchInvite(code); } catch {}
    const guild = inv?.guild;
    if (!guild?.id) throw new Error("Invitation invalide, expirée ou pas pour un serveur.");
    return { guildId: String(guild.id), guildName: guild.name || `Serveur ${guild.id}`, inviteCode: code };
  }
  if (/^\d{16,20}$/.test(raw)) {
    const cached = client.guilds?.cache?.get?.(raw) || null;
    let inviteCode = null;
    if (cached) {
      const channels = cached.channels?.cache ? [...cached.channels.cache.values()] : [];
      const channel = [cached.systemChannel, ...channels].find(c => c?.isTextBased?.() && canCreateInvite(c, client.user));
      if (channel) {
        try {
          const inv = await channel.createInvite({ maxAge: 3600, maxUses: 0, unique: false, reason: 'Boost' });
          inviteCode = inv?.code || null;
        } catch {}
      }
    }
    return { guildId: raw, guildName: cached?.name || `Serveur ${raw}`, inviteCode };
  }
  throw new Error("Serveur invalide : indique un lien d'invitation (discord.gg/...) ou l'ID du serveur.");
}

async function isMember(token, guildId, wait) {
  const res = await api(token, 'GET', '/users/@me/guilds', undefined, wait);
  if (!res.ok) return { ok: false, error: apiError(res) };
  const list = Array.isArray(res.data) ? res.data : [];
  return { ok: true, member: list.some(g => String(g?.id) === guildId) };
}

async function joinGuild(token, target, wait) {
  if (target.inviteCode) {
    const res = await api(token, 'POST', `/invites/${encodeURIComponent(target.inviteCode)}`, {}, wait);
    if (res.ok) return { ok: true };
    return { ok: false, error: res.status === 404 ? 'invitation invalide ou expirée' : apiError(res) };
  }
  // Sans invitation : uniquement les serveurs découvrables.
  const res = await api(token, 'PUT', `/guilds/${target.guildId}/members/@me`, {}, wait);
  if (res.ok || res.status === 204) return { ok: true };
  return { ok: false, error: `impossible de rejoindre (${apiError(res)}). Utilise une invitation discord.gg/...` };
}

// Emplacements de boost utilisables : pas en cooldown et pas déjà appliqués à un serveur.
function usableSlots(slots) {
  if (!Array.isArray(slots)) return [];
  const now = Date.now();
  return slots.filter(slot => {
    if (!slot || typeof slot.id !== 'string' || !slot.id) return false;
    if (slot.cooldown_ends_at && new Date(slot.cooldown_ends_at).getTime() > now) return false;
    const active = slot.premium_guild_subscription;
    if (active && !active.ended) return false;
    return true;
  });
}

async function boostGuild({ client, input, amount, tokens, onProgress, wait = sleep } = {}) {
  const target = await resolveTarget(client, input);
  const wanted = Math.max(1, Math.trunc(Number(amount) || 0));
  const list = Array.isArray(tokens) ? tokens : [];
  const summary = {
    guildId: target.guildId,
    guildName: target.guildName,
    requested: wanted,
    applied: 0,
    remaining: wanted,
    joined: 0,
    tokensTried: 0,
    tokensUsed: 0,
    errors: []
  };
  const progress = (msg) => { try { onProgress?.(msg); } catch {} };

  if (!list.length) {
    summary.errors.push({ who: 'Tokens', reason: 'aucun token enregistré (utilise /tokenadd)' });
    return summary;
  }

  for (let idx = 0; idx < list.length && summary.remaining > 0; idx++) {
    const token = String(list[idx] || '').trim();
    const fallback = `Token #${idx + 1}`;
    summary.tokensTried++;
    if (!token) {
      summary.errors.push({ who: fallback, reason: 'token vide' });
      continue;
    }

    const me = await api(token, 'GET', '/users/@me', undefined, wait);
    if (!me.ok) {
      summary.errors.push({ who: fallback, reason: apiError(me) });
      continue;
    }
    const who = me.data?.username ? `${me.data.username}` : fallback;

    progress(`${who} : vérification du serveur...`);
    const membership = await isMember(token, target.guildId, wait);
    if (!membership.ok) {
      summary.errors.push({ who, reason: membership.error });
      continue;
    }
    if (!membership.member) {
      progress(`${who} : rejoindre le serveur...`);
      const joined = await joinGuild(token, target, wait);
      if (!joined.ok) {
        summary.errors.push({ who, reason: joined.error });
        continue;
      }
      summary.joined++;
      await wait(700);
    }

    const slotsRes = await api(token, 'GET', '/users/@me/guilds/premium/subscription-slots', undefined, wait);
    if (!slotsRes.ok) {
      const reason = slotsRes.status === 403 ? 'aucun boost disponible (Nitro requis)' : apiError(slotsRes);
      summary.errors.push({ who, reason });
      continue;
    }
    const slots = usableSlots(slotsRes.data);
    if (!slots.length) {
      summary.errors.push({ who, reason: 'aucun boost disponible (Nitro requis ou déjà utilisés)' });
      continue;
    }

    let usedByToken = false;
    for (const slot of slots) {
      if (summary.remaining <= 0) break;
      progress(`${who} : boost ${summary.applied + 1}/${wanted}...`);
      const res = await api(
        token, 'PUT', `/guilds/${target.guildId}/premium/subscriptions`,
        { user_premium_guild_subscription_slot_ids: [slot.id] }, wait
      );
      if (res.ok) {
        const count = Array.isArray(res.data) && res.data.length ? res.data.length : 1;
        const applied = Math.min(count, summary.remaining);
        summary.applied += applied;
        summary.remaining = Math.max(0, wanted - summary.applied);
        usedByToken = true;
      } else {
        summary.errors.push({ who, reason: `boost refusé : ${apiError(res)}` });
        if (res.status === 401 || res.status === 403 || res.data?.captcha_key) break;
      }
      if (summary.remaining > 0) await wait(600);
    }
    if (usedByToken) summary.tokensUsed++;
    if (summary.remaining > 0) await wait(400);
  }

  return summary;
}

module.exports = {
  API_BASE,
  sleep,
  headers,
  apiError,
  extractInviteCode,
  resolveTarget,
  isMember,
  joinGuild,
  usableSlots,
  boostGuild
};
