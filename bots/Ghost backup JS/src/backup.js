const { ChannelType } = require('discord.js');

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

const MAX_ROLES = 250;
const MAX_CATEGORIES = 50;
const MAX_CHANNELS = 500;
const MAX_OVERWRITES = 100;

const norm = s => String(s || '').trim().toLowerCase();
const pos = c => (Number.isFinite(c?.rawPosition) ? c.rawPosition : Number.isFinite(c?.position) ? c.position : 0);

function bitfieldString(v) {
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number' && Number.isFinite(v)) return BigInt(Math.trunc(v)).toString();
  const s = String(v ?? '0').trim();
  return /^\d+$/.test(s) ? s : '0';
}

function toBigInt(v) {
  try { return BigInt(bitfieldString(v)); } catch { return 0n; }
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

function captureGuild(guild) {
  const roles = [...guild.roles.cache.values()]
    .filter(r => r.id !== guild.id && !r.managed)
    .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0))
    .map(r => ({
      name: r.name,
      color: Number.isInteger(r.color) ? r.color : 0,
      hoist: !!r.hoist,
      mentionable: !!r.mentionable,
      permissions: bitfieldString(r.permissions?.bitfield ?? r.permissions ?? 0),
      position: Number(r.position) || 0
    }));

  const all = [...guild.channels.cache.values()];
  const categories = all
    .filter(c => c.type === ChannelType.GuildCategory)
    .sort((a, b) => pos(a) - pos(b))
    .map(c => ({ name: c.name, position: pos(c), permissionOverwrites: serializeOverwrites(c) }));

  const channels = all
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

  return validateBackup({ roles, categories, channels });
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

  return { roles, categories, channels };
}

function resolveOverwrites(list, guild, roleMap) {
  const map = new Map();
  for (const o of list || []) {
    let id = null;
    let type = 0;
    if (o.everyone) {
      id = guild.id;
      type = 0;
    } else if (o.type === 1) {
      if (!guild.members?.cache?.has?.(o.memberId)) continue;
      id = o.memberId;
      type = 1;
    } else {
      const role = roleMap.get(norm(o.roleName));
      if (!role) continue;
      id = role.id;
      type = 0;
    }
    const allow = toBigInt(o.allow);
    const deny = toBigInt(o.deny);
    map.set(`${type}:${id}`, { id, type, allow, deny });
  }
  return [...map.values()];
}

async function restoreGuild(guild, rawBackup) {
  const backup = validateBackup(rawBackup);
  const report = {
    rolesCreated: 0,
    rolesReused: 0,
    categoriesCreated: 0,
    categoriesReused: 0,
    channelsCreated: 0,
    channelsReused: 0,
    errors: []
  };
  const addError = msg => { if (report.errors.length < 25) report.errors.push(msg); };
  const reason = 'Restauration Ghost backup JS';

  let existingRoles = [...guild.roles.cache.values()];
  try {
    const fetched = await guild.roles.fetch();
    if (fetched) existingRoles = [...fetched.values()];
  } catch {}

  const roleMap = new Map();
  for (const r of backup.roles) {
    const key = norm(r.name);
    let role = existingRoles.find(x => x.id !== guild.id && !x.managed && norm(x.name) === key) || null;
    if (role) {
      report.rolesReused++;
    } else {
      try {
        role = await guild.roles.create({
          name: r.name,
          color: r.color,
          hoist: r.hoist,
          mentionable: r.mentionable,
          permissions: toBigInt(r.permissions),
          reason
        });
        existingRoles.push(role);
        report.rolesCreated++;
      } catch (e) {
        addError(`Rôle ${r.name} : ${e.message}`);
        continue;
      }
    }
    if (role) roleMap.set(key, role);
  }
  for (const r of guild.roles.cache.values()) {
    const key = norm(r.name);
    if (!roleMap.has(key)) roleMap.set(key, r);
  }

  const currentChannels = () => [...guild.channels.cache.values()];
  const categoryMap = new Map();
  for (const c of backup.categories) {
    const key = norm(c.name);
    let category = currentChannels().find(ch => ch.type === ChannelType.GuildCategory && norm(ch.name) === key) || null;
    if (category) {
      report.categoriesReused++;
    } else {
      const overwrites = resolveOverwrites(c.permissionOverwrites, guild, roleMap);
      const options = { name: c.name, type: ChannelType.GuildCategory, reason };
      if (overwrites.length) options.permissionOverwrites = overwrites;
      try {
        category = await guild.channels.create(options);
        report.categoriesCreated++;
      } catch (e) {
        addError(`Catégorie ${c.name} : ${e.message}`);
        continue;
      }
    }
    if (category) categoryMap.set(key, category);
  }

  for (const c of backup.channels) {
    const parent = c.parentName ? categoryMap.get(norm(c.parentName)) || null : null;
    const key = norm(c.name);
    const existing = currentChannels().find(ch =>
      ch.type === c.type && norm(ch.name) === key && (ch.parentId || null) === (parent?.id || null)
    );
    if (existing) {
      report.channelsReused++;
      continue;
    }
    const overwrites = resolveOverwrites(c.permissionOverwrites, guild, roleMap);
    const options = { name: c.name, type: c.type, reason };
    if (parent) options.parent = parent.id;
    if (overwrites.length) options.permissionOverwrites = overwrites;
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
    try {
      await guild.channels.create(options);
      report.channelsCreated++;
    } catch (e) {
      try {
        const base = { name: c.name, type: c.type, reason };
        if (parent) base.parent = parent.id;
        if (overwrites.length) base.permissionOverwrites = overwrites;
        await guild.channels.create(base);
        report.channelsCreated++;
      } catch (e2) {
        addError(`Salon ${c.name} : ${e2.message}`);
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
