// Réglages de Gestion V4 depuis le panel web, serveur par serveur.
// Le bot tourne dans le même processus que le manager : on passe par ses propres modules
// (même cache require), donc les changements sont pris en compte tout de suite et
// enregistrés dans data/guilds.json de la copie du client.
const path = require('path');
const fs = require('fs');

const PRODUCT = 'Gestion V4';
const AUTOMOD_KEYS = [
  ['antilink', 'Anti-liens'],
  ['antiinvite', 'Anti-invitations Discord'],
  ['antispam', 'Anti-spam'],
  ['anticaps', 'Anti-majuscules'],
  ['antimention', 'Anti-mentions de masse'],
];
const PUNITIONS = ['derank', 'kick', 'ban'];

const isGestion = sub => sub && sub.product === PRODUCT;

function modules(sub, runner) {
  const dir = runner.dirOf(sub);
  const file = name => path.join(dir, 'src', `${name}.js`);
  if (!fs.existsSync(file('levels'))) {
    const e = new Error('Cette copie du bot est trop ancienne : clique sur « Mettre à jour » puis réessaie.');
    e.status = 409;
    throw e;
  }
  return {
    levels: require(file('levels')),
    settings: require(file('settings')),
    logs: require(file('logs')),
    automod: require(file('automod')),
    antiraid: require(file('antiraid')),
    store: require(file('store')),
  };
}

function guildOf(client, gid) {
  const g = client?.guilds?.cache?.get(String(gid));
  if (!g) {
    const e = new Error('Le bot doit être en ligne et présent sur ce serveur.');
    e.status = 404;
    throw e;
  }
  return g;
}

const TEXT_TYPES = new Set([0, 5]);          // salon textuel, annonces
const NOXP_TYPES = new Set([0, 2, 4, 5, 13, 15]); // + vocal, catégorie, stage, forum

function channelsOf(guild, types) {
  return [...guild.channels.cache.values()]
    .filter(c => types.has(c.type))
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map(c => ({ id: c.id, name: c.name, type: c.type }));
}

function rolesOf(guild) {
  const me = guild.members?.me;
  const top = me?.roles?.highest?.position ?? 0;
  return [...guild.roles.cache.values()]
    .filter(r => r.id !== guild.id)
    .sort((a, b) => b.position - a.position)
    .map(r => ({ id: r.id, name: r.name, color: r.hexColor || '#99aab5', usable: !r.managed && r.position < top }));
}

function getConfig(sub, runner, gid) {
  const m = modules(sub, runner);
  const guild = guildOf(runner.get(sub.id), gid);
  const am = m.automod.normalize(m.store.peek(guild.id, m.automod.KEY));
  const raid = m.antiraid.settings(guild.id);
  return {
    guild: { id: guild.id, name: guild.name, icon: typeof guild.iconURL === 'function' ? guild.iconURL({ size: 64 }) : null },
    prefix: m.settings.getPrefix(guild.id),
    defaultPrefix: m.settings.defaultPrefix(),
    logsChannel: m.logs.getConfig(guild.id).channelId,
    levels: m.levels.config(guild.id),
    levelLimits: m.levels.LIMITS,
    automod: AUTOMOD_KEYS.map(([key, label]) => ({ key, label, on: Boolean(am[key]) })),
    protections: m.antiraid.FLAGS.map(([key, label]) => ({ key, label, on: m.antiraid.isOn(guild.id, key) })),
    punition: raid.punition || 'derank',
    punitions: PUNITIONS,
    channels: channelsOf(guild, TEXT_TYPES),
    noXpChannelChoices: channelsOf(guild, NOXP_TYPES),
    roles: rolesOf(guild),
  };
}

function applyConfig(sub, runner, gid, body) {
  const m = modules(sub, runner);
  const guild = guildOf(runner.get(sub.id), gid);
  const b = body && typeof body === 'object' ? body : {};
  const changed = [];
  const hasChannel = id => guild.channels.cache.has(String(id));
  const hasRole = id => guild.roles.cache.has(String(id)) && String(id) !== guild.id;

  if (b.prefix !== undefined) {
    const p = String(b.prefix || '').trim();
    if (!p) m.settings.resetPrefix(guild.id);
    else if (p.length > 5 || /\s/.test(p)) throw Object.assign(new Error('Préfixe invalide (5 caractères max, sans espace).'), { status: 400 });
    else m.settings.setPrefix(guild.id, p);
    changed.push('préfixe');
  }
  if (b.logsChannel !== undefined) {
    const id = b.logsChannel ? String(b.logsChannel) : null;
    if (id && !hasChannel(id)) throw Object.assign(new Error('Salon des logs introuvable.'), { status: 400 });
    m.logs.setConfig(guild.id, { channelId: id });
    changed.push('logs');
  }
  if (b.levels && typeof b.levels === 'object') {
    const l = b.levels;
    const patch = {};
    if (l.enabled !== undefined) patch.enabled = Boolean(l.enabled);
    for (const k of ['xpMin', 'xpMax', 'cooldown']) if (l[k] !== undefined) patch[k] = Number(l[k]);
    if (l.channelId !== undefined) {
      const c = l.channelId === 'off' ? 'off' : l.channelId ? String(l.channelId) : null;
      if (c && c !== 'off' && !hasChannel(c)) throw Object.assign(new Error("Salon d'annonce introuvable."), { status: 400 });
      patch.channelId = c;
    }
    if (l.message !== undefined) patch.message = String(l.message || '').trim() || m.levels.DEFAULT_MESSAGE;
    if (l.stack !== undefined) patch.stack = Boolean(l.stack);
    if (Array.isArray(l.rewards)) {
      const seen = new Set();
      patch.rewards = l.rewards
        .map(r => ({ level: parseInt(r?.level, 10), roleId: String(r?.roleId || '') }))
        .filter(r => Number.isInteger(r.level) && r.level >= 1 && r.level <= 500 && hasRole(r.roleId) && !seen.has(r.level) && seen.add(r.level))
        .slice(0, 25);
    }
    if (Array.isArray(l.noXpChannels)) patch.noXpChannels = [...new Set(l.noXpChannels.map(String))].filter(hasChannel).slice(0, 50);
    if (Array.isArray(l.noXpRoles)) patch.noXpRoles = [...new Set(l.noXpRoles.map(String))].filter(hasRole).slice(0, 50);
    m.levels.setConfig(guild.id, patch);
    changed.push('niveaux');
  }
  if (b.automod && typeof b.automod === 'object') {
    const cur = m.automod.settings(guild.id);
    for (const [key] of AUTOMOD_KEYS) if (b.automod[key] !== undefined) cur[key] = Boolean(b.automod[key]);
    m.store.set(guild.id, m.automod.KEY, cur);
    changed.push('automod');
  }
  if (b.protections && typeof b.protections === 'object') {
    for (const [key] of m.antiraid.FLAGS) if (b.protections[key] !== undefined) m.antiraid.setFlag(guild.id, key, Boolean(b.protections[key]));
    changed.push('protections');
  }
  if (b.punition !== undefined) {
    if (!PUNITIONS.includes(b.punition)) throw Object.assign(new Error('Punition invalide.'), { status: 400 });
    m.antiraid.settings(guild.id).punition = b.punition;
    m.store.save();
    changed.push('punition');
  }
  m.store.save();
  return { guild, changed };
}

module.exports = { PRODUCT, isGestion, getConfig, applyConfig };
