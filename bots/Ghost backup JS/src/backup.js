const { ChannelType, AttachmentBuilder } = require('discord.js');
const { KEYS, DEFAULT_LEGACY } = require('./modules');

const ALLOWED_TYPES = new Set([
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildCategory,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum
]);
const TEXT_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
const VOICE_TYPES = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);
const TEXT_GROUP = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum]);
const VOICE_GROUP = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

const MAX_ROLES = 250;
const MAX_CATEGORIES = 50;
const MAX_CHANNELS = 500;
const MAX_OVERWRITES = 100;
const MAX_MEMBERS = 1000;
const MAX_BANS = 1000;
const MAX_EMOJIS = 250;
const MAX_STICKERS = 60;
const MAX_IMAGE_BYTES = 2_000_000;
const ID_RE = /^\d{17,20}$/;
const CDN_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const DELETE_POOL = 10;
const CREATE_POOL = 10;

const norm = s => String(s || '').trim().toLowerCase();
const pos = c => (Number.isFinite(c?.position) ? c.position : Number.isFinite(c?.rawPosition) ? c.rawPosition : 0);
const groupKey = type => (TEXT_GROUP.has(type) ? 'text' : VOICE_GROUP.has(type) ? 'voice' : String(type));
const groupRank = type => (TEXT_GROUP.has(type) ? 0 : VOICE_GROUP.has(type) ? 1 : 2);

function bitfieldString(v) {
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number' && Number.isFinite(v)) return BigInt(Math.trunc(v)).toString();
  const s = String(v ?? '0').trim();
  return /^\d+$/.test(s) ? s : '0';
}

function toBigInt(v) {
  try { return BigInt(bitfieldString(v)); } catch { return 0n; }
}

async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, run));
  return results;
}

function serializeOverwrites(channel) {
  const cache = channel?.permissionOverwrites?.cache;
  if (!cache) return [];
  const guild = channel.guild;
  const out = [];
  for (const o of cache.values()) {
    const allow = bitfieldString(o.allow?.bitfield ?? o.allow ?? 0);
    const deny = bitfieldString(o.deny?.bitfield ?? o.deny ?? 0);
    const isMember = Number(o.type) === 1;
    if (isMember) {
      if (!/^\d{17,20}$/.test(String(o.id || ''))) continue;
      out.push({ type: 1, memberId: String(o.id), allow, deny });
      continue;
    }
    if (o.id === guild.id || o.id === guild.roles?.everyone?.id) {
      out.push({ everyone: true, type: 0, allow, deny });
      continue;
    }
    const role = guild.roles?.cache?.get(o.id);
    if (!role) continue;
    out.push({ type: 0, roleName: role.name, allow, deny });
  }
  return out.slice(0, MAX_OVERWRITES);
}

const validChannel = ch => !!(ch && typeof ch === 'object' && Number.isFinite(ch.type));
// Seuls les salons sauvegardables sont supprimes/recrees (les fils et salons speciaux sont ignores).
const backupableChannel = ch => validChannel(ch) && (ch.type === ChannelType.GuildCategory || ALLOWED_TYPES.has(ch.type));
const validRole = r => !!(r && typeof r === 'object' && r.id);

// Seules les images hébergées par Discord sont acceptées (évite de télécharger une URL arbitraire d'un JSON importé)
function safeUrl(u) {
  try {
    const x = new URL(String(u));
    if (x.protocol !== 'https:' || !CDN_HOSTS.has(x.hostname)) return null;
    const s = x.toString();
    return s.length <= 500 ? s : null;
  } catch {
    return null;
  }
}

async function downloadImage(url) {
  const safe = safeUrl(url);
  if (!safe) return null;
  try {
    const res = await fetch(safe, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length && buf.length <= MAX_IMAGE_BYTES ? buf : null;
  } catch {
    return null;
  }
}

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.trunc(Number(v)) || 0));

function validateExtras(raw) {
  const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

  const members = [];
  for (const m of arr(raw.members, MAX_MEMBERS)) {
    if (!m || !ID_RE.test(String(m.id))) continue;
    const roles = (Array.isArray(m.roles) ? m.roles : []).map(r => String(r).trim().slice(0, 100)).filter(Boolean).slice(0, 250);
    if (roles.length) members.push({ id: String(m.id), roles });
  }

  const bans = arr(raw.bans, MAX_BANS)
    .filter(b => b && ID_RE.test(String(b.id)))
    .map(b => ({ id: String(b.id), reason: b.reason ? String(b.reason).slice(0, 400) : null }));

  const emojis = arr(raw.emojis, MAX_EMOJIS)
    .map(e => ({
      name: String(e?.name || '').replace(/[^\w]/g, '').slice(0, 32),
      animated: !!e?.animated,
      url: safeUrl(e?.url)
    }))
    .filter(e => e.name.length >= 2 && e.url);

  const stickers = arr(raw.stickers, MAX_STICKERS)
    .map(s => ({
      name: String(s?.name || '').trim().slice(0, 30),
      description: String(s?.description || '').trim().slice(0, 100),
      tags: String(s?.tags || s?.name || '').trim().slice(0, 200),
      url: safeUrl(s?.url)
    }))
    .filter(s => s.name.length >= 2 && s.url);

  let settings = null;
  const s = raw.settings;
  if (s && typeof s === 'object' && !Array.isArray(s)) {
    settings = {
      name: String(s.name || '').trim().slice(0, 100) || null,
      description: s.description ? String(s.description).slice(0, 120) : null,
      verificationLevel: clampInt(s.verificationLevel, 0, 4),
      defaultMessageNotifications: clampInt(s.defaultMessageNotifications, 0, 1),
      explicitContentFilter: clampInt(s.explicitContentFilter, 0, 2),
      afkTimeout: [60, 300, 900, 1800, 3600].includes(Number(s.afkTimeout)) ? Number(s.afkTimeout) : 300,
      preferredLocale: typeof s.preferredLocale === 'string' ? s.preferredLocale.slice(0, 10) : null,
      iconURL: safeUrl(s.iconURL),
      afkChannelName: s.afkChannelName ? String(s.afkChannelName).slice(0, 100) : null,
      systemChannelName: s.systemChannelName ? String(s.systemChannelName).slice(0, 100) : null
    };
  }
  return { settings, members, bans, emojis, stickers };
}

// Capture les modules demandés. Un module qui échoue (permission, intent...) est retiré de la sauvegarde.
async function captureGuild(guild, modules = DEFAULT_LEGACY, onProgress = null) {
  const wanted = new Set((Array.isArray(modules) ? modules : DEFAULT_LEGACY).filter(k => KEYS.includes(k)));
  const raw = { roles: [], categories: [], channels: [] };
  const status = {};
  const errors = {};

  let allChannels = null;
  const getChannels = async () => {
    if (allChannels) return allChannels;
    try { await guild.channels.fetch(); } catch {}
    allChannels = [...guild.channels.cache.values()].filter(validChannel);
    return allChannels;
  };

  const capture = {
    async channels() {
      raw.channels = (await getChannels())
        .filter(c => c.type !== ChannelType.GuildCategory && ALLOWED_TYPES.has(c.type))
        .sort((a, b) => pos(a) - pos(b))
        .map(c => {
          const item = {
            name: c.name,
            type: c.type,
            position: pos(c),
            parentName: c.parent?.name || null,
            permissionOverwrites: serializeOverwrites(c)
          };
          if (TEXT_TYPES.has(c.type)) {
            item.topic = c.topic || '';
            item.nsfw = !!c.nsfw;
            item.slowmode = Number(c.rateLimitPerUser) || 0;
          } else if (c.type === ChannelType.GuildForum) {
            item.topic = c.topic || '';
            item.nsfw = !!c.nsfw;
          } else if (VOICE_TYPES.has(c.type)) {
            item.bitrate = Number(c.bitrate) || 0;
            item.userLimit = Number(c.userLimit) || 0;
          }
          return item;
        });
    },
    async settings() {
      raw.settings = {
        name: guild.name,
        description: guild.description || null,
        verificationLevel: guild.verificationLevel,
        defaultMessageNotifications: guild.defaultMessageNotifications,
        explicitContentFilter: guild.explicitContentFilter,
        afkTimeout: guild.afkTimeout,
        preferredLocale: guild.preferredLocale || null,
        iconURL: guild.iconURL({ extension: 'png', size: 1024 }) || null,
        afkChannelName: guild.afkChannel?.name || null,
        systemChannelName: guild.systemChannel?.name || null
      };
    },
    async categories() {
      raw.categories = (await getChannels())
        .filter(c => c.type === ChannelType.GuildCategory)
        .sort((a, b) => pos(a) - pos(b))
        .map(c => ({ name: c.name, position: pos(c), permissionOverwrites: serializeOverwrites(c) }));
    },
    async roles() {
      try { await guild.roles.fetch(); } catch {}
      raw.roles = [...guild.roles.cache.values()]
        .filter(r => validRole(r) && r.id !== guild.id && !r.managed)
        .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0))
        .map(r => ({
          name: r.name,
          color: Number.isInteger(r.color) ? r.color : 0,
          hoist: !!r.hoist,
          mentionable: !!r.mentionable,
          permissions: bitfieldString(r.permissions?.bitfield ?? r.permissions ?? 0),
          position: Number(r.position) || 0
        }));
    },
    // Liste via l'API REST : demande l'option « Server Members Intent » activée dans le Developer Portal
    async members() {
      const list = await guild.members.list({ limit: MAX_MEMBERS });
      raw.members = [...list.values()]
        .filter(m => !m.user?.bot)
        .map(m => ({
          id: m.id,
          roles: [...m.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed).map(r => r.name)
        }))
        .filter(m => m.roles.length);
    },
    async bans() {
      const list = await guild.bans.fetch({ limit: MAX_BANS });
      raw.bans = [...list.values()].map(b => ({ id: b.user.id, reason: b.reason || null }));
    },
    async emojis() {
      const list = await guild.emojis.fetch();
      raw.emojis = [...list.values()]
        .slice(0, MAX_EMOJIS)
        .map(e => ({ name: e.name, animated: !!e.animated, url: e.imageURL ? e.imageURL() : e.url }));
    },
    async stickers() {
      const list = await guild.stickers.fetch();
      raw.stickers = [...list.values()]
        .filter(s => s.format !== 3) // les stickers Lottie ne peuvent pas être recréés par un bot
        .slice(0, MAX_STICKERS)
        .map(s => ({ name: s.name, description: s.description || '', tags: s.tags || s.name, url: s.url }));
    }
  };

  const kept = [];
  for (const key of KEYS) {
    if (!wanted.has(key)) continue;
    try {
      await capture[key]();
      status[key] = true;
      kept.push(key);
    } catch (e) {
      status[key] = false;
      errors[key] = e?.message || 'erreur inconnue';
    }
    if (onProgress) await onProgress(key, status[key]);
  }

  raw.modules = kept;
  return { data: validateBackup(raw), status, errors };
}

function sanitizeOverwrites(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const o of list.slice(0, MAX_OVERWRITES)) {
    if (!o || typeof o !== 'object') continue;
    const allow = bitfieldString(o.allow);
    const deny = bitfieldString(o.deny);
    if (o.everyone) {
      out.push({ everyone: true, type: 0, allow, deny });
      continue;
    }
    if (Number(o.type) === 1) {
      const memberId = String(o.memberId || '');
      if (/^\d{17,20}$/.test(memberId)) out.push({ type: 1, memberId, allow, deny });
      continue;
    }
    const roleName = String(o.roleName || '').trim().slice(0, 100);
    if (roleName) out.push({ type: 0, roleName, allow, deny });
  }
  return out;
}

function validateBackup(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Format de sauvegarde invalide.');
  const rawRoles = raw.roles;
  const rawCategories = raw.categories;
  const rawChannels = raw.channels;
  if (!Array.isArray(rawRoles) || !Array.isArray(rawCategories) || !Array.isArray(rawChannels)) {
    throw new Error('Format de sauvegarde invalide : listes roles, categories et channels manquantes.');
  }
  if (rawRoles.length > MAX_ROLES || rawCategories.length > MAX_CATEGORIES || rawChannels.length > MAX_CHANNELS) {
    throw new Error(`Sauvegarde trop volumineuse (limites : ${MAX_ROLES} rôles, ${MAX_CATEGORIES} catégories, ${MAX_CHANNELS} salons).`);
  }

  const roles = [];
  for (const r of rawRoles) {
    if (!r || typeof r !== 'object') continue;
    const name = String(r.name || '').trim().slice(0, 100);
    if (!name) continue;
    const color = Number.isInteger(r.color) ? Math.max(0, Math.min(0xFFFFFF, r.color)) : 0;
    roles.push({
      name,
      color,
      hoist: !!r.hoist,
      mentionable: !!r.mentionable,
      permissions: bitfieldString(r.permissions),
      position: Number.isFinite(Number(r.position)) ? Number(r.position) : 0
    });
  }
  roles.sort((a, b) => a.position - b.position);

  const categories = [];
  for (const c of rawCategories) {
    if (!c || typeof c !== 'object') continue;
    const name = String(c.name || '').trim().slice(0, 100);
    if (!name) continue;
    categories.push({
      name,
      position: Number.isFinite(Number(c.position)) ? Number(c.position) : 0,
      permissionOverwrites: sanitizeOverwrites(c.permissionOverwrites)
    });
  }
  categories.sort((a, b) => a.position - b.position);

  const channels = [];
  for (const c of rawChannels) {
    if (!c || typeof c !== 'object') continue;
    const name = String(c.name || '').trim().slice(0, 100);
    const type = Number(c.type);
    if (!name || !ALLOWED_TYPES.has(type) || type === ChannelType.GuildCategory) continue;
    const channel = {
      name,
      type,
      position: Number.isFinite(Number(c.position)) ? Number(c.position) : 0,
      parentName: c.parentName ? String(c.parentName).trim().slice(0, 100) : null,
      permissionOverwrites: sanitizeOverwrites(c.permissionOverwrites)
    };
    if (TEXT_TYPES.has(type)) {
      channel.topic = String(c.topic || '').slice(0, 1024);
      channel.nsfw = !!c.nsfw;
      channel.slowmode = Math.max(0, Math.min(21600, Math.trunc(Number(c.slowmode) || 0)));
    } else if (type === ChannelType.GuildForum) {
      channel.topic = String(c.topic || '').slice(0, 1024);
      channel.nsfw = !!c.nsfw;
    } else if (VOICE_TYPES.has(type)) {
      channel.bitrate = Math.max(0, Math.trunc(Number(c.bitrate) || 0));
      channel.userLimit = Math.max(0, Math.min(99, Math.trunc(Number(c.userLimit) || 0)));
    }
    channels.push(channel);
  }
  channels.sort((a, b) => a.position - b.position);

  const modules = Array.isArray(raw.modules) ? KEYS.filter(k => raw.modules.includes(k)) : [...DEFAULT_LEGACY];
  return { modules, roles, categories, channels, ...validateExtras(raw) };
}

// Le bot n'a que l'intent Guilds : les membres ne sont pas en cache, on les verifie via l'API.
async function hasMember(guild, id, memberCache) {
  if (guild.members?.cache?.has?.(id)) return true;
  if (memberCache.has(id)) return memberCache.get(id);
  const pending = typeof guild.members?.fetch === 'function'
    ? guild.members.fetch(id).then(m => !!m, () => false)
    : Promise.resolve(false);
  memberCache.set(id, pending);
  return pending;
}

async function resolveOverwrites(list, guild, roleMap, memberCache = new Map()) {
  const map = new Map();
  let skipped = 0;
  for (const o of list || []) {
    let id = null;
    let type = 0;
    if (o.everyone) {
      id = guild.id;
      type = 0;
    } else if (Number(o.type) === 1) {
      if (!(await hasMember(guild, o.memberId, memberCache))) {
        skipped++;
        continue;
      }
      id = o.memberId;
      type = 1;
    } else {
      const role = roleMap.get(norm(o.roleName));
      if (!role) {
        skipped++;
        continue;
      }
      id = role.id;
      type = 0;
    }
    const allow = toBigInt(o.allow);
    const deny = toBigInt(o.deny);
    map.set(`${type}:${id}`, { id, type, allow, deny });
  }
  return { list: [...map.values()], skipped };
}

async function restoreGuild(guild, rawBackup) {
  const backup = validateBackup(rawBackup);
  const report = {
    rolesDeleted: 0,
    channelsDeleted: 0,
    categoriesDeleted: 0,
    rolesCreated: 0,
    rolesPositioned: 0,
    categoriesCreated: 0,
    categoriesPositioned: 0,
    channelsCreated: 0,
    channelsPositioned: 0,
    permissionsUpdated: 0,
    overwritesSkipped: 0,
    membersRestored: 0,
    bansAdded: 0,
    emojisDeleted: 0,
    emojisCreated: 0,
    stickersDeleted: 0,
    stickersCreated: 0,
    settingsApplied: false,
    errors: []
  };
  const addError = msg => { if (report.errors.length < 25) report.errors.push(msg); };
  const reason = 'Restauration Ghost backup JS';
  const has = k => backup.modules.includes(k);
  const doRoles = has('roles');
  const doCategories = has('categories');
  const doChannels = has('channels');

  async function syncOverwrites(channel, resolved) {
    if (!channel || typeof channel.permissionOverwrites?.set !== 'function') return;
    const current = channel.permissionOverwrites.cache?.size ?? 0;
    if (!resolved.length && current === 0) return;
    try {
      await channel.permissionOverwrites.set(resolved, reason);
      report.permissionsUpdated++;
    } catch (e) {
      addError(`Permissions ${channel.name} : ${e.message}`);
    }
  }

  // 1. Recupere l'etat actuel du serveur (salons et roles).
  // Discord peut renvoyer des entrees nulles ou d'un type inconnu de discord.js : on les ignore.
  let channels = [...guild.channels.cache.values()].filter(backupableChannel);
  let roles = [...guild.roles.cache.values()].filter(validRole);
  await Promise.all([
    (async () => {
      try {
        await guild.roles.fetch?.();
        roles = [...guild.roles.cache.values()].filter(validRole);
      } catch {}
    })(),
    (async () => {
      try {
        const fetched = await guild.channels.fetch?.();
        if (fetched && typeof fetched.values === 'function') {
          const list = [...fetched.values()].filter(backupableChannel);
          if (list.length || !fetched.size) channels = list;
        } else if (guild.channels.cache?.size) channels = [...guild.channels.cache.values()].filter(backupableChannel);
      } catch {}
    })()
  ]);

  // 2. Supprime tous les salons : salons d'abord, puis categories (en parallele par paquets).
  const deleteChannel = async ch => {
    try {
      if (typeof ch.delete === 'function') await ch.delete(reason);
      return true;
    } catch (e) {
      addError(`Suppression ${ch.name || ch.id} : ${e.message}`);
      return false;
    }
  };
  const nonCategories = channels.filter(ch => ch.type !== ChannelType.GuildCategory);
  const categoryList = channels.filter(ch => ch.type === ChannelType.GuildCategory);
  await runPool(doChannels ? nonCategories : [], DELETE_POOL, async ch => {
    if (await deleteChannel(ch)) report.channelsDeleted++;
  });
  await runPool(doCategories ? categoryList : [], DELETE_POOL, async ch => {
    if (await deleteChannel(ch)) report.categoriesDeleted++;
  });

  // 3. Supprime tous les roles existants sauf @everyone, roles geres et roles au-dessus du bot.
  let me = guild.members?.me || null;
  if (!me && typeof guild.members?.fetchMe === 'function') {
    try { me = await guild.members.fetchMe(); } catch {}
  }
  const botTop = me?.roles?.highest?.position ?? null;
  const deletedRoleIds = new Set();
  const roleTargets = [];
  for (const r of (doRoles ? roles : [])) {
    if (r.id === guild.id || r.managed) continue;
    if (botTop !== null && Number(r.position) >= botTop) {
      addError(`Rôle ${r.name} : au-dessus du bot, non supprimé.`);
      continue;
    }
    roleTargets.push(r);
  }
  await runPool(roleTargets, DELETE_POOL, async r => {
    try {
      if (typeof r.delete === 'function') {
        await r.delete(reason);
        deletedRoleIds.add(r.id);
        report.rolesDeleted++;
      }
    } catch (e) {
      addError(`Suppression du rôle ${r.name} : ${e.message}`);
    }
  });

  // 4. Recree les roles un par un, du plus haut au plus bas.
  // Discord place chaque nouveau role tout en bas (juste au-dessus de @everyone) : en creant le plus haut
  // en premier, la hierarchie finale est la bonne sans reordonner. En parallele, l'ordre serait aleatoire.
  const createdRoles = new Array(backup.roles.length).fill(null);
  for (let idx = backup.roles.length - 1; idx >= 0; idx--) {
    const r = backup.roles[idx];
    try {
      const role = await guild.roles.create({
        name: r.name,
        colors: { primaryColor: r.color },
        hoist: r.hoist,
        mentionable: r.mentionable,
        permissions: toBigInt(r.permissions),
        reason
      });
      if (role) {
        createdRoles[idx] = role;
        report.rolesCreated++;
      }
    } catch (e) {
      addError(`Rôle ${r.name} : ${e.message}`);
    }
  }

  // Table des roles pour les permissions : roles recrees en priorite, puis roles restants (integrations).
  const roleMap = new Map();
  for (const r of [...guild.roles.cache.values()]) {
    if (deletedRoleIds.has(r.id)) continue;
    const key = norm(r.name);
    if (!roleMap.has(key)) roleMap.set(key, r);
  }
  backup.roles.forEach((r, idx) => {
    const role = createdRoles[idx];
    if (role) roleMap.set(norm(r.name), role);
  });

  // 5. Verifie la hierarchie des roles (du plus bas au plus haut) et la corrige si besoin.
  const orderedRoles = createdRoles.filter(Boolean);
  if (orderedRoles.length) {
    try { await guild.roles.fetch?.(); } catch {}
    const raws = orderedRoles.map(r => guild.roles.cache?.get(r.id)?.rawPosition);
    const known = raws.every(Number.isFinite);
    const inOrder = known && raws.every((p, i) => i === 0 || p > raws[i - 1]);
    if (inOrder || orderedRoles.length === 1) {
      report.rolesPositioned = orderedRoles.length;
    } else {
      // On reutilise les memes emplacements : les roles sont tous sous celui du bot, donc c'est toujours autorise.
      const slots = known ? [...raws].sort((x, y) => x - y) : orderedRoles.map((_, i) => i + 1);
      let batchOk = false;
      if (typeof guild.roles?.setPositions === 'function') {
        try {
          await guild.roles.setPositions(orderedRoles.map((role, i) => ({ role: role.id, position: slots[i] })));
          report.rolesPositioned = orderedRoles.length;
          batchOk = true;
        } catch (e) {
          addError(`Hiérarchie des rôles : ${e.message}`);
        }
      }
      if (!batchOk) {
        // Repli : un role a la fois, du plus bas au plus haut (jamais en parallele, sinon l'ordre se melange).
        for (let i = 0; i < orderedRoles.length; i++) {
          const role = orderedRoles[i];
          try {
            if (typeof guild.roles?.setPosition === 'function') await guild.roles.setPosition(role, i + 1, { reason });
            else if (typeof role.setPosition === 'function') await role.setPosition(i + 1, { reason });
            else break;
            report.rolesPositioned++;
          } catch (e) {
            addError(`Hiérarchie du rôle ${role.name} : ${e.message}`);
          }
        }
      }
    }
  }

  // 6. Recree les categories en parallele avec leurs permissions.
  const memberCache = new Map();
  const resolvedCategories = await runPool(backup.categories, CREATE_POOL, async c => {
    const ow = await resolveOverwrites(c.permissionOverwrites, guild, roleMap, memberCache);
    report.overwritesSkipped += ow.skipped;
    return { c, ow };
  });
  const createdCategories = new Array(backup.categories.length).fill(null);
  await runPool(resolvedCategories, CREATE_POOL, async ({ c, ow }, idx) => {
    const options = { name: c.name, type: ChannelType.GuildCategory, reason };
    if (ow.list.length) options.permissionOverwrites = ow.list;
    let category = null;
    let permsApplied = false;
    try {
      category = await guild.channels.create(options);
      permsApplied = true;
    } catch (e) {
      try {
        category = await guild.channels.create({ name: c.name, type: ChannelType.GuildCategory, reason });
      } catch (e2) {
        addError(`Catégorie ${c.name} : ${e2.message}`);
        return;
      }
    }
    if (!category) return;
    createdCategories[idx] = category;
    report.categoriesCreated++;
    if (permsApplied) {
      if (ow.list.length) report.permissionsUpdated++;
    } else {
      await syncOverwrites(category, ow.list);
    }
  });

  const categoryByName = new Map();
  backup.categories.forEach((c, idx) => {
    const category = createdCategories[idx];
    if (category && !categoryByName.has(norm(c.name))) categoryByName.set(norm(c.name), category);
  });
  if (!doCategories) {
    for (const ch of guild.channels.cache.values()) {
      if (ch?.type === ChannelType.GuildCategory && !categoryByName.has(norm(ch.name))) categoryByName.set(norm(ch.name), ch);
    }
  }

  // 7. Recree les salons en parallele avec leurs proprietes et permissions.
  const categoryRank = new Map(backup.categories.map((c, i) => [norm(c.name), i]));
  const orderedChannels = [...backup.channels].sort((a, b) => {
    const ra = a.parentName ? (categoryRank.get(norm(a.parentName)) ?? backup.categories.length) : backup.categories.length;
    const rb = b.parentName ? (categoryRank.get(norm(b.parentName)) ?? backup.categories.length) : backup.categories.length;
    if (ra !== rb) return ra - rb;
    const ga = groupRank(a.type);
    const gb = groupRank(b.type);
    if (ga !== gb) return ga - gb;
    return a.position - b.position;
  });
  const resolvedChannels = await runPool(orderedChannels, CREATE_POOL, async c => {
    const parent = c.parentName ? categoryByName.get(norm(c.parentName)) || null : null;
    if (c.parentName && !parent) addError(`Salon ${c.name} : catégorie ${c.parentName} introuvable.`);
    const ow = await resolveOverwrites(c.permissionOverwrites, guild, roleMap, memberCache);
    report.overwritesSkipped += ow.skipped;
    return { c, parent, ow };
  });
  const channelResults = new Array(resolvedChannels.length).fill(null);
  await runPool(resolvedChannels, CREATE_POOL, async ({ c, parent, ow }, idx) => {
    const options = { name: c.name, type: c.type, reason };
    if (parent) options.parent = parent.id;
    if (ow.list.length) options.permissionOverwrites = ow.list;
    if (TEXT_TYPES.has(c.type)) {
      if (c.topic) options.topic = c.topic;
      options.nsfw = !!c.nsfw;
      if (c.slowmode > 0) options.rateLimitPerUser = c.slowmode;
    } else if (c.type === ChannelType.GuildForum) {
      if (c.topic) options.topic = c.topic;
      options.nsfw = !!c.nsfw;
    } else if (VOICE_TYPES.has(c.type)) {
      if (c.bitrate > 0) options.bitrate = c.bitrate;
      if (c.userLimit > 0) options.userLimit = c.userLimit;
    }
    let created = null;
    let permsApplied = false;
    try {
      created = await guild.channels.create(options);
      permsApplied = true;
    } catch (e) {
      try {
        const base = { name: c.name, type: c.type, reason };
        if (parent) base.parent = parent.id;
        if (ow.list.length) base.permissionOverwrites = ow.list;
        created = await guild.channels.create(base);
        permsApplied = true;
      } catch (e2) {
        try {
          const minimal = { name: c.name, type: c.type, reason };
          if (parent) minimal.parent = parent.id;
          created = await guild.channels.create(minimal);
        } catch (e3) {
          addError(`Salon ${c.name} : ${e3.message}`);
          return;
        }
      }
    }
    if (!created) return;
    report.channelsCreated++;
    if (permsApplied) {
      if (ow.list.length) report.permissionsUpdated++;
    } else {
      await syncOverwrites(created, ow.list);
    }
    channelResults[idx] = { c, ch: created, parent };
  });

  // 8. Ordre final : categories puis groupes de salons, en un seul appel groupe.
  const positionEntries = [];
  const groups = new Map();
  backup.categories.forEach((c, idx) => {
    const category = createdCategories[idx];
    if (category) positionEntries.push({ channel: category, position: idx });
  });
  const placedChannels = channelResults.filter(Boolean);
  for (const entry of placedChannels) {
    const parentKey = entry.parent ? entry.parent.id : '';
    const gk = `${parentKey}\u0000${groupKey(entry.c.type)}`;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push(entry);
  }
  const groupOrders = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.c.position - b.c.position);
    groupOrders.push(list);
    // Les salons ont deja leur parent (cree avec) : on n'envoie que la position.
    // Envoyer parent_id pour plusieurs salons dans le meme appel PATCH est refuse par Discord (code 40009).
    list.forEach((entry, i) => {
      positionEntries.push({ channel: entry.ch, position: i });
    });
  }
  let positionsBatchOk = false;
  if (positionEntries.length && typeof guild.channels?.setPositions === 'function') {
    try {
      await guild.channels.setPositions(positionEntries);
      report.categoriesPositioned = backup.categories.filter((c, i) => createdCategories[i]).length;
      report.channelsPositioned = placedChannels.length;
      positionsBatchOk = true;
    } catch (e) {
      addError(`Ordre des salons : ${e.message}`);
    }
  }
  if (!positionsBatchOk) {
    const catItems = backup.categories.map((c, i) => ({ c, category: createdCategories[i], i })).filter(x => x.category);
    await runPool(catItems, 4, async ({ c, category, i }) => {
      try {
        if (typeof guild.channels?.setPosition === 'function') await guild.channels.setPosition(category, i, { reason });
        else if (typeof category.setPosition === 'function') await category.setPosition(i, { reason });
        else return;
        report.categoriesPositioned++;
      } catch (e) {
        addError(`Ordre de la catégorie ${c.name} : ${e.message}`);
      }
    });
    const flat = [];
    for (const list of groupOrders) list.forEach((entry, i) => flat.push({ ...entry, i }));
    await runPool(flat, 4, async ({ c, ch, i }) => {
      try {
        if (typeof guild.channels?.setPosition === 'function') await guild.channels.setPosition(ch, i, { reason });
        else if (typeof ch.setPosition === 'function') await ch.setPosition(i, { reason });
        else return;
        report.channelsPositioned++;
      } catch (e) {
        addError(`Ordre du salon ${c.name} : ${e.message}`);
      }
    });
  }

  // 9. Modules supplémentaires : membres, bannis, émojis, stickers, paramètres.
  if (has('members') && backup.members.length) {
    await runPool(backup.members, 5, async m => {
      try {
        const ids = [...new Set(m.roles.map(n => roleMap.get(norm(n))?.id).filter(Boolean))];
        if (!ids.length) return;
        const member = await guild.members.fetch(m.id).catch(() => null);
        if (!member) return;
        await member.roles.add(ids, reason);
        report.membersRestored++;
      } catch (e) {
        addError(`Membre ${m.id} : ${e.message}`);
      }
    });
  }

  if (has('bans') && backup.bans.length) {
    await runPool(backup.bans, 5, async b => {
      try {
        await guild.bans.create(b.id, { reason: b.reason || reason });
        report.bansAdded++;
      } catch (e) {
        addError(`Bannissement ${b.id} : ${e.message}`);
      }
    });
  }

  if (has('emojis')) {
    // On télécharge les images avant de supprimer quoi que ce soit.
    const files = (await runPool(backup.emojis, 5, async e => {
      const buf = await downloadImage(e.url);
      return buf ? { e, buf } : null;
    })).filter(Boolean);
    if (!backup.emojis.length || files.length) {
      try { await guild.emojis.fetch(); } catch {}
      await runPool([...guild.emojis.cache.values()], 5, async e => {
        try { await e.delete(reason); report.emojisDeleted++; } catch (err) { addError(`Suppression de l'émoji ${e.name} : ${err.message}`); }
      });
      await runPool(files, 3, async ({ e, buf }) => {
        try {
          await guild.emojis.create({ attachment: buf, name: e.name, reason });
          report.emojisCreated++;
        } catch (err) {
          addError(`Émoji ${e.name} : ${err.message}`);
        }
      });
    } else {
      addError('Émojis : images introuvables, émojis actuels conservés.');
    }
  }

  if (has('stickers')) {
    const files = (await runPool(backup.stickers, 3, async s => {
      const buf = await downloadImage(s.url);
      return buf ? { s, buf } : null;
    })).filter(Boolean);
    if (!backup.stickers.length || files.length) {
      try { await guild.stickers.fetch(); } catch {}
      await runPool([...guild.stickers.cache.values()], 3, async s => {
        try { await s.delete(reason); report.stickersDeleted++; } catch (err) { addError(`Suppression du sticker ${s.name} : ${err.message}`); }
      });
      await runPool(files, 2, async ({ s, buf }) => {
        try {
          const ext = /\.(gif|png)(\?|$)/i.exec(s.url)?.[1]?.toLowerCase() || 'png';
          await guild.stickers.create({
            file: new AttachmentBuilder(buf, { name: `sticker.${ext}` }),
            name: s.name,
            tags: s.tags || s.name,
            description: s.description || undefined,
            reason
          });
          report.stickersCreated++;
        } catch (err) {
          addError(`Sticker ${s.name} : ${err.message}`);
        }
      });
    } else {
      addError('Stickers : images introuvables, stickers actuels conservés.');
    }
  }

  if (has('settings') && backup.settings) {
    const s = backup.settings;
    const find = (name, types) => (name
      ? [...guild.channels.cache.values()].find(c => c && types.has(c.type) && norm(c.name) === norm(name))
      : null);
    const afk = find(s.afkChannelName, VOICE_GROUP);
    const sys = find(s.systemChannelName, TEXT_TYPES);
    const icon = s.iconURL ? await downloadImage(s.iconURL) : null;
    const core = {
      verificationLevel: s.verificationLevel,
      defaultMessageNotifications: s.defaultMessageNotifications,
      explicitContentFilter: s.explicitContentFilter,
      afkTimeout: s.afkTimeout,
      afkChannel: s.afkChannelName ? (afk?.id ?? undefined) : null,
      systemChannel: s.systemChannelName ? (sys?.id ?? undefined) : null,
      reason
    };
    if (s.name) core.name = s.name;
    if (icon) core.icon = icon;
    try {
      await guild.edit({ ...core, ...(s.description ? { description: s.description } : {}), ...(s.preferredLocale ? { preferredLocale: s.preferredLocale } : {}) });
      report.settingsApplied = true;
    } catch (e) {
      try {
        await guild.edit(core);
        report.settingsApplied = true;
      } catch (e2) {
        addError(`Paramètres du serveur : ${e2.message}`);
      }
    }
  }

  return report;
}

module.exports = {
  ALLOWED_TYPES,
  MAX_ROLES,
  MAX_CATEGORIES,
  MAX_CHANNELS,
  captureGuild,
  validateBackup,
  restoreGuild
};
