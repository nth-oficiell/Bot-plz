// Blacklist globale du manager : bannit un utilisateur de tous les serveurs de tous les bots
// (manager, bots clients et bots perso des managers revendeurs) et le re-bannit des qu'il rejoint.
const { data, save } = require('./db');

// Registre partage des clients de bots (cle -> client). Les runners y ajoutent leurs clients.
// Partage via globalThis pour que les copies du produit Manager (bots perso) y accedent aussi.
const clients = (globalThis.__glowBotClients ??= new Map());

function normalizeEntry(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return {
      by: value.by ? String(value.by) : null,
      reason: String(value.reason || '').trim().slice(0, 300),
      at: Number(value.at) || Date.now()
    };
  }
  return { by: null, reason: typeof value === 'string' ? value.trim().slice(0, 300) : '', at: Date.now() };
}

function store() {
  const current = data.blacklist;
  // Format normal : objet { id: { by, reason, at } }.
  if (current && typeof current === 'object' && !Array.isArray(current)) {
    if (current.users === undefined || Object.keys(current).some(k => k !== 'users')) return current;
  }
  // Anciens formats possibles : tableau [id, ...], { users: [...] } ou { users: { id: ... } }.
  const source = Array.isArray(current) ? current : (current && typeof current === 'object' ? current.users : null);
  const next = {};
  if (Array.isArray(source)) {
    for (const item of source) {
      const isObj = Boolean(item && typeof item === 'object');
      const id = String(isObj ? item.id ?? '' : item ?? '').trim();
      if (id) next[id] = isObj ? normalizeEntry(item) : { by: null, reason: '', at: Date.now() };
    }
  } else if (source && typeof source === 'object') {
    for (const [id, item] of Object.entries(source)) {
      if (String(id).trim()) next[id] = normalizeEntry(item);
    }
  }
  data.blacklist = next;
  save();
  return next;
}

function isBlacklisted(userId) {
  const id = String(userId ?? '');
  return Boolean(id && store()[id]);
}

function add(userId, info = {}) {
  const id = String(userId ?? '');
  if (!id) return null;
  const entry = {
    by: info.by ? String(info.by) : null,
    reason: String(info.reason || '').trim().slice(0, 300),
    at: Date.now()
  };
  store()[id] = entry;
  save();
  return entry;
}

function remove(userId) {
  const id = String(userId ?? '');
  const s = store();
  if (!id || !s[id]) return false;
  delete s[id];
  save();
  return true;
}

function list() {
  return Object.entries(store()).map(([id, e]) => ({ id, ...e }));
}

function reasonFor(userId) {
  const e = store()[String(userId ?? '')];
  const reason = e?.reason ? ` : ${e.reason}` : '';
  return `Blacklist globale${reason}`.slice(0, 500);
}

function register(key, client) {
  if (!key || !client) return;
  clients.set(String(key), client);
}

function unregister(key, client) {
  const k = String(key ?? '');
  if (!k) return;
  if (!client || clients.get(k) === client) clients.delete(k);
}

// Clients connectes de tous les bots (manager, bots clients, bots perso).
function activeClients(extra = []) {
  const out = [];
  const seen = new Set();
  const push = c => {
    if (!c || seen.has(c)) return;
    if (!c.user || !c.guilds?.cache) return;
    seen.add(c);
    out.push(c);
  };
  for (const c of clients.values()) push(c);
  for (const c of extra) push(c);
  return out;
}

// Groupe les serveurs de tous les bots connectes par serveur unique (plusieurs bots peuvent etre dans le meme serveur).
// personalBots = nombre de bots perso (mgr:<manager>:<bot>) inclus dans le total botCount.
function guildGroups(options = {}) {
  const groups = new Map();
  let botCount = 0;
  let personalBots = 0;
  const seen = new Set();
  const add = (key, client) => {
    if (!client || seen.has(client)) return;
    if (!client.user || !client.guilds?.cache) return;
    seen.add(client);
    botCount++;
    if (String(key || '').startsWith('mgr:')) personalBots++;
    for (const guild of client.guilds.cache.values()) {
      let entry = groups.get(guild.id);
      if (!entry) {
        entry = { id: guild.id, name: guild.name || String(guild.id), copies: [] };
        groups.set(guild.id, entry);
      }
      entry.copies.push(guild);
    }
  };
  for (const [key, client] of clients.entries()) add(key, client);
  for (const client of options.extraClients || []) add('', client);
  return { botCount, personalBots, items: [...groups.values()] };
}

// Bannit un utilisateur dans tous les serveurs uniques de tous les bots.
// Si plusieurs bots sont dans le meme serveur, essaie chacun jusqu'a un succes.
async function banEverywhere(userId, options = {}) {
  const id = String(userId ?? '');
  const reason = options.reason !== undefined ? String(options.reason).slice(0, 500) : reasonFor(id);
  const { botCount, items } = guildGroups(options);

  let banned = 0;
  const failed = [];
  let next = 0;
  const worker = async () => {
    while (true) {
      const idx = next++;
      if (idx >= items.length) return;
      const entry = items[idx];
      let ok = false;
      for (const guild of entry.copies) {
        try {
          await guild.bans.create(id, { reason });
          ok = true;
          break;
        } catch (e) {
          if (/already banned|déjà banni/i.test(String(e?.message || ''))) { ok = true; break; }
        }
      }
      if (ok) banned++;
      else failed.push(entry.name);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, worker));
  return {
    bots: botCount,
    guilds: items.length,
    banned,
    failed: failed.length,
    failedNames: failed.slice(0, 5)
  };
}

// Debannit un utilisateur dans tous les serveurs uniques de tous les bots.
// Si plusieurs bots sont dans le meme serveur, essaie chacun jusqu'a un succes.
async function unbanEverywhere(userId, options = {}) {
  const id = String(userId ?? '');
  const reason = options.reason !== undefined ? String(options.reason).slice(0, 500) : 'Retire de la blacklist globale';
  const { botCount, items } = guildGroups(options);

  let unbanned = 0;
  let absent = 0;
  const failed = [];
  let next = 0;
  const worker = async () => {
    while (true) {
      const idx = next++;
      if (idx >= items.length) return;
      const entry = items[idx];
      let ok = false;
      let already = false;
      for (const guild of entry.copies) {
        try {
          await guild.bans.remove(id, reason ? { reason } : undefined);
          ok = true;
          break;
        } catch (e) {
          const msg = String(e?.message || '');
          if (e?.code === 10026 || /unknown ban/i.test(msg)) { ok = true; already = true; break; }
        }
      }
      if (ok) {
        if (already) absent++;
        else unbanned++;
      } else failed.push(entry.name);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, worker));
  return {
    bots: botCount,
    guilds: items.length,
    unbanned,
    absent,
    failed: failed.length,
    failedNames: failed.slice(0, 5)
  };
}

// Re-bannit le membre s'il est blackliste (evenement guildMemberAdd de chaque bot).
async function handleMemberAdd(member) {
  if (!member || !isBlacklisted(member.id)) return false;
  const guild = member.guild;
  if (!guild?.bans?.create) return false;
  try {
    await guild.bans.create(member.id, { reason: reasonFor(member.id) });
    return true;
  } catch {
    return false;
  }
}

// Ajoute la surveillance des reconnexions a un client de bot.
function attach(client) {
  if (!client || typeof client.on !== 'function' || client.__glowBlacklistAttached) return;
  client.__glowBlacklistAttached = true;
  try { require('./botlog').attachGuilds(client); } catch {}
  client.on('guildMemberAdd', member => {
    handleMemberAdd(member).catch(() => {});
  });
}

// Acces global pour les copies du produit Manager (bots perso des managers revendeurs).
globalThis.__glowBlacklist = { isBlacklisted, attach, handleMemberAdd, reasonFor, register };

module.exports = {
  isBlacklisted, add, remove, list, reasonFor,
  register, unregister, activeClients, guildGroups, banEverywhere, unbanEverywhere, handleMemberAdd, attach,
  clients
};
