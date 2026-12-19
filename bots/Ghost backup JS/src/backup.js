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
const TEXT_GROUP = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum]);
const VOICE_GROUP = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

const MAX_ROLES = 250;
const MAX_CATEGORIES = 50;
const MAX_CHANNELS = 500;
const MAX_OVERWRITES = 100;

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
  let skipped = 0;
  for (const o of list || []) {
    let id = null;
    let type = 0;
    if (o.everyone) {
      id = guild.id;
      type = 0;
    } else if (Number(o.type) === 1) {
      if (!guild.members?.cache?.has?.(o.memberId)) {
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

async function moveChannel(channel, position, guild, reason) {
  if (typeof channel?.setPosition === 'function') {
    await channel.setPosition(position, { reason });
    return true;
  }
  if (typeof guild.channels?.setPosition === 'function') {
    await guild.channels.setPosition(channel, position, { reason });
    return true;
  }
  return false;
}

async function restoreGuild(guild, rawBackup) {
  const backup = validateBackup(rawBackup);
  const report = {
    rolesCreated: 0,
    rolesReused: 0,
    rolesUpdated: 0,
    rolesPositioned: 0,
    categoriesCreated: 0,
    categoriesReused: 0,
    categoriesPositioned: 0,
    channelsCreated: 0,
    channelsReused: 0,
    channelsUpdated: 0,
    channelsPositioned: 0,
    permissionsUpdated: 0,
    overwritesSkipped: 0,
    errors: []
  };
  const addError = msg => { if (report.errors.length < 25) report.errors.push(msg); };
  const reason = 'Restauration Ghost backup JS';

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

  let existingRoles = [...guild.roles.cache.values()];
  try {
    const fetched = await guild.roles.fetch();
    if (fetched) existingRoles = [...fetched.values()];
  } catch {}

  const roleMap = new Map();
  const usedRoleIds = new Set();
  for (const r of backup.roles) {
    const key = norm(r.name);
    let role = existingRoles.find(x =>
      x.id !== guild.id && !x.managed && norm(x.name) === key && !usedRoleIds.has(x.id)
    ) || null;
    if (role) {
      usedRoleIds.add(role.id);
      report.rolesReused++;
      const currentPerms = bitfieldString(role.permissions?.bitfield ?? role.permissions ?? 0);
      const currentColor = Number.isInteger(role.color) ? role.color : 0;
      const needsEdit = currentColor !== r.color || !!role.hoist !== r.hoist ||
        !!role.mentionable !== r.mentionable || currentPerms !== r.permissions;
      if (needsEdit && typeof role.edit === 'function') {
        try {
          await role.edit({
            colors: { primaryColor: r.color },
            hoist: r.hoist,
            mentionable: r.mentionable,
            permissions: toBigInt(r.permissions),
            reason
          });
          report.rolesUpdated++;
        } catch (e) {
          addError(`Rôle ${r.name} : ${e.message}`);
        }
      }
    } else {
      try {
        role = await guild.roles.create({
          name: r.name,
          colors: { primaryColor: r.color },
          hoist: r.hoist,
          mentionable: r.mentionable,
          permissions: toBigInt(r.permissions),
          reason
        });
        existingRoles.push(role);
        usedRoleIds.add(role.id);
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

  const orderedRoles = [];
  const seenPosRoleIds = new Set();
  for (const r of backup.roles) {
    const role = roleMap.get(norm(r.name));
    if (role && !seenPosRoleIds.has(role.id)) {
      seenPosRoleIds.add(role.id);
      orderedRoles.push(role);
    }
  }
  for (let i = 0; i < orderedRoles.length; i++) {
    const role = orderedRoles[i];
    try {
      if (typeof role.setPosition === 'function') await role.setPosition(i + 1, { reason });
      else if (typeof guild.roles?.setPosition === 'function') await guild.roles.setPosition(role, i + 1, { reason });
      else continue;
      report.rolesPositioned++;
    } catch (e) {
      addError(`Hiérarchie du rôle ${role.name} : ${e.message}`);
    }
  }

  const currentChannels = () => [...guild.channels.cache.values()];
  const categoryByBackup = new Map();
  const categoryByName = new Map();
  const usedCategoryIds = new Set();
  for (const c of backup.categories) {
    const key = norm(c.name);
    let category = currentChannels().find(ch =>
      ch.type === ChannelType.GuildCategory && norm(ch.name) === key && !usedCategoryIds.has(ch.id)
    ) || null;
    const ow = resolveOverwrites(c.permissionOverwrites, guild, roleMap);
    report.overwritesSkipped += ow.skipped;
    let reused = false;
    let permsAppliedAtCreate = false;
    if (category) {
      reused = true;
      report.categoriesReused++;
    } else {
      const options = { name: c.name, type: ChannelType.GuildCategory, reason };
      if (ow.list.length) options.permissionOverwrites = ow.list;
      try {
        category = await guild.channels.create(options);
        report.categoriesCreated++;
        permsAppliedAtCreate = true;
      } catch (e) {
        try {
          category = await guild.channels.create({ name: c.name, type: ChannelType.GuildCategory, reason });
          report.categoriesCreated++;
        } catch (e2) {
          addError(`Catégorie ${c.name} : ${e2.message}`);
          continue;
        }
      }
    }
    if (!category) continue;
    usedCategoryIds.add(category.id);
    if (!reused && permsAppliedAtCreate) {
      if (ow.list.length) report.permissionsUpdated++;
    } else {
      await syncOverwrites(category, ow.list);
    }
    categoryByBackup.set(c, category);
    if (!categoryByName.has(key)) categoryByName.set(key, category);
  }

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

  const channelByBackup = new Map();
  const usedChannelIds = new Set();
  for (const c of orderedChannels) {
    const parent = c.parentName ? categoryByName.get(norm(c.parentName)) || null : null;
    if (c.parentName && !parent) addError(`Salon ${c.name} : catégorie ${c.parentName} introuvable.`);
    const key = norm(c.name);
    const existing = currentChannels().find(ch =>
      ch.type === c.type && norm(ch.name) === key &&
      (ch.parentId || null) === (parent?.id || null) && !usedChannelIds.has(ch.id)
    ) || null;
    const ow = resolveOverwrites(c.permissionOverwrites, guild, roleMap);
    report.overwritesSkipped += ow.skipped;
    let channel = existing;
    let reused = false;
    if (existing) {
      reused = true;
      usedChannelIds.add(existing.id);
      report.channelsReused++;
      const edit = {};
      if (TEXT_TYPES.has(c.type)) {
        if ((existing.topic || '') !== c.topic) edit.topic = c.topic;
        if (!!existing.nsfw !== !!c.nsfw) edit.nsfw = c.nsfw;
        if ((Number(existing.rateLimitPerUser) || 0) !== c.slowmode) edit.rateLimitPerUser = c.slowmode;
      } else if (c.type === ChannelType.GuildForum) {
        if ((existing.topic || '') !== c.topic) edit.topic = c.topic;
        if (!!existing.nsfw !== !!c.nsfw) edit.nsfw = c.nsfw;
      } else if (VOICE_TYPES.has(c.type)) {
        if (c.bitrate > 0 && (Number(existing.bitrate) || 0) !== c.bitrate) edit.bitrate = c.bitrate;
        if ((Number(existing.userLimit) || 0) !== c.userLimit) edit.userLimit = c.userLimit;
      }
      if (Object.keys(edit).length && typeof existing.edit === 'function') {
        try {
          await existing.edit({ ...edit, reason });
          report.channelsUpdated++;
        } catch (e) {
          addError(`Salon ${c.name} : ${e.message}`);
        }
      }
    } else {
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
      let permsAppliedAtCreate = false;
      try {
        created = await guild.channels.create(options);
        permsAppliedAtCreate = true;
      } catch (e) {
        try {
          const base = { name: c.name, type: c.type, reason };
          if (parent) base.parent = parent.id;
          if (ow.list.length) base.permissionOverwrites = ow.list;
          created = await guild.channels.create(base);
          permsAppliedAtCreate = true;
        } catch (e2) {
          try {
            const minimal = { name: c.name, type: c.type, reason };
            if (parent) minimal.parent = parent.id;
            created = await guild.channels.create(minimal);
          } catch (e3) {
            addError(`Salon ${c.name} : ${e3.message}`);
            continue;
          }
        }
      }
      if (!created) continue;
      usedChannelIds.add(created.id);
      report.channelsCreated++;
      channel = created;
      if (!reused) {
        if (permsAppliedAtCreate) {
          if (ow.list.length) report.permissionsUpdated++;
        } else {
          await syncOverwrites(created, ow.list);
        }
      }
    }
    if (reused && channel) await syncOverwrites(channel, ow.list);
    if (channel) channelByBackup.set(c, channel);
  }

  for (let i = 0; i < backup.categories.length; i++) {
    const c = backup.categories[i];
    const category = categoryByBackup.get(c);
    if (!category) continue;
    try {
      if (await moveChannel(category, i, guild, reason)) report.categoriesPositioned++;
    } catch (e) {
      addError(`Ordre de la catégorie ${c.name} : ${e.message}`);
    }
  }

  const groups = new Map();
  for (const c of backup.channels) {
    const ch = channelByBackup.get(c);
    if (!ch) continue;
    const parentKey = c.parentName ? norm(c.parentName) : '';
    const gk = `${parentKey}\u0000${groupKey(c.type)}`;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push({ c, ch });
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.c.position - b.c.position);
    for (let i = 0; i < list.length; i++) {
      try {
        if (await moveChannel(list[i].ch, i, guild, reason)) report.channelsPositioned++;
      } catch (e) {
        addError(`Ordre du salon ${list[i].c.name} : ${e.message}`);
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
