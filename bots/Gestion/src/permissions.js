const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags,
} = require('discord.js');
const store = require('./store');
const botconfig = require('./botconfig');
const owners = require('./owners');
const buyers = require('./buyers');
const permctx = require('./permctx');
const { td, sep, V2, ContainerBuilder } = require('./ui');

const KEY = 'perms';
const CONFIGS_KEY = 'permconfigs';
const NO_MENTIONS = { parse: [] };
const PAGE_SIZE = 12;
// Commandes toujours accessibles (consultation des permissions)
const EXEMPT = new Set(['help', 'helpall', 'perm']);
const EXTRA_COMMANDS = ['prison', 'jail', 'unjail', 'ticket', 'claim', 'unclaim', 'close', 'reopen', 'rename', 'transcript', 'stars', 'ticketadd', 'ticketremove', 'modmail', 'reply', 'closemail', 'rolemenu', 'msgrole', 'afk', 'clearafk', 'clearemojis', 'create', 'delete', 'sticky', 'delsticky', 'editsticker', 'emojirename', 'firstmessage', 'hideall', 'unhideall', 'lockall', 'unlockall', 'lockreact', 'unlockreact', 'permpic', 'unpermpic', 'permpicall', 'unpermpicall', 'modchannel', 'norenew', 'piconly', 'sync', 'autothread', 'threadmessage', 'addrole', 'delrole', 'antiaddrole', 'antibanrole', 'antidelrole', 'noderank', 'roleboosters', 'autoroles', 'createrole', 'deleterole', 'editrole', 'nickrole', 'limitrole', 'rolesave', 'temprole', 'untemprole'];
const DEFAULT_MESSAGE = "Tu n'as pas la permission d'utiliser cette commande.";

function state(guildId) {
  const s = store.get(guildId, KEY, {});
  s.grants = s.grants || {};
  s.levels = s.levels || {};
  s.specific = s.specific || {};
  s.public = s.public || { enabled: true, channels: {} };
  s.public.channels = s.public.channels || {};
  s.blocked = s.blocked || [];
  s.blockedCmds = s.blockedCmds || {};
  s.noperm = s.noperm || { mode: 'default', message: '', delay: 0 };
  return s;
}
const save = () => store.save();

// ---------- Outils ----------
const slashDefs = () => require('./slash').defs;
function commandNames() {
  return [...new Set([...Object.keys(slashDefs()), ...EXTRA_COMMANDS, ...require('./levelcmds').COMMANDS, 'container', 'soutien', 'ghostping', 'compteur', 'honeypot', 'joinsettings', 'variables', ...require('./owner').OWNER_COMMANDS, ...require('./owner').CONFIG_COMMANDS])].sort();
}
const isKnownCommand = (name) => commandNames().includes(name);
function publicByDefault(cmd) {
  const def = slashDefs()[cmd];
  return !!def && !def.perms;
}

function parseLevel(token) {
  const m = String(token || '').trim().toLowerCase().match(/^(?:public|perm\s*)?(\d)?$/);
  if (!m) return null;
  if (String(token).trim().toLowerCase() === 'public') return 0;
  return m[1] === undefined ? null : Number(m[1]);
}

// Extrait les mentions et IDs d'un texte (séparés par des virgules ou des espaces)
function parseTargets(guild, text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(/<@&(\d{17,20})>|<@!?(\d{17,20})>|\b(\d{17,20})\b/g)) {
    const id = m[1] || m[2] || m[3];
    if (seen.has(id)) continue;
    seen.add(id);
    const type = m[1] ? 'role' : m[2] ? 'user' : guild.roles.cache.has(id) ? 'role' : 'user';
    out.push({ id, type });
  }
  return out;
}

const mention = (t) => (t.type === 'role' ? `<@&${t.id}>` : `<@${t.id}>`);
const mentionId = (guild, id) => (guild.roles.cache.has(id) ? `<@&${id}>` : `<@${id}>`);

function isOwnerLike(guild, userId) {
  return userId === guild.ownerId || owners.isOwner(userId) || buyers.isBuyer(userId);
}

function memberLevel(guild, member, userId) {
  if (isOwnerLike(guild, userId)) return 9;
  const s = state(guild.id);
  let level = 0;
  for (let n = 1; n <= 9; n++) {
    const ids = s.grants[n] || [];
    if (ids.includes(userId) || (member && ids.some((id) => member.roles?.cache?.has(id)))) level = n;
  }
  return level;
}

function publicAllowed(guildId, channelId) {
  const s = state(guildId);
  if (channelId in s.public.channels) return !!s.public.channels[channelId];
  return s.public.enabled !== false;
}

// ---------- Contrôle d'accès ----------
function check(ctx, cmd) {
  const { guild, member, user, channel } = ctx;
  if (!guild || !user) return { ok: true };
  if (isOwnerLike(guild, user.id)) return { ok: true };
  const s = store.peek(guild.id, KEY);
  if (!s) return { ok: true };
  const st = state(guild.id);
  const isAdmin = !!member?.permissions?.has('Administrator');

  if (st.blocked.length && st.blocked.includes(channel?.id) && !isAdmin) return { ok: false, reason: 'block' };
  if (st.blockedCmds[cmd]?.includes(channel?.id) && !isAdmin) return { ok: false, reason: 'block' };

  const specific = st.specific[cmd] || [];
  if (specific.length && (specific.includes(user.id) || specific.some((id) => member?.roles?.cache?.has(id)))) {
    return { ok: true, bypass: true };
  }

  const level = memberLevel(guild, member, user.id);
  const override = st.levels[cmd];
  if (override !== undefined) {
    if (override === 0) {
      if (publicAllowed(guild.id, channel?.id) || level >= 1) return { ok: true, bypass: true };
      return { ok: false, reason: 'public' };
    }
    return level >= override ? { ok: true, bypass: true } : { ok: false, reason: 'perm' };
  }
  if (!EXEMPT.has(cmd) && publicByDefault(cmd) && !publicAllowed(guild.id, channel?.id) && level < 1 && !isAdmin) {
    return { ok: false, reason: 'public' };
  }
  return { ok: true };
}

function denyText(guild, user, cmd) {
  const st = state(guild.id);
  if (st.noperm.mode === 'off') return null;
  if (st.noperm.mode === 'set' && st.noperm.message) {
    return st.noperm.message.replace(/\{user\}/gi, `<@${user.id}>`).replace(/\{command\}/gi, cmd);
  }
  return DEFAULT_MESSAGE;
}

async function deny(message, cmd, verdict) {
  if (verdict.reason === 'block') return;
  const text = denyText(message.guild, message.author, cmd);
  if (!text) return;
  const sent = await message.channel.send({ content: text, allowedMentions: { users: [message.author.id] } }).catch(() => null);
  const delay = state(message.guild.id).noperm.delay;
  if (sent && delay > 0) setTimeout(() => sent.delete().catch(() => {}), delay * 1000);
}

async function denySlash(i, verdict, cmd) {
  if (verdict.reason === 'block') {
    return i.reply({ content: 'Les commandes du bot sont bloquées dans ce salon.', flags: MessageFlags.Ephemeral });
  }
  const text = denyText(i.guild, i.user, cmd) || DEFAULT_MESSAGE;
  return i.reply({ content: text, flags: MessageFlags.Ephemeral, allowedMentions: NO_MENTIONS });
}

// ---------- Affichages ----------
const container = (parts, rows = []) => {
  const c = new ContainerBuilder();
  parts.forEach((p, idx) => {
    if (p === '---') c.addSeparatorComponents(sep());
    else c.addTextDisplayComponents(td(p));
  });
  for (const r of rows) c.addActionRowComponents(r);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
};

function renderPerm(guild, prefix = '+') {
  const st = state(guild.id);
  const blocks = ['## 📋 Liste des rôles par permissions'];
  const lines = [];
  for (let n = 0; n <= 9; n++) {
    const ids = n === 0 ? [] : (st.grants[n] || []);
    if (n >= 4 && !ids.length) continue;
    const label = n === 0 ? 'Public' : `Perm${n}`;
    lines.push(`**${label}**\n${ids.length ? ids.map((id) => mentionId(guild, id)).join(' ') : 'Aucun'}`);
  }
  blocks.push(lines.join('\n\n'));
  blocks.push(`-# Voir ${prefix}helpall pour voir les commandes auxquelles chaque permission donne accès`);
  return container(blocks);
}

function effectiveLevel(st, cmd) {
  if (st.levels[cmd] !== undefined) return String(st.levels[cmd]);
  return publicByDefault(cmd) ? '0' : 'd';
}

function renderHelpAll(guild, userId, level = '0', page = 0, prefix = '+') {
  const st = state(guild.id);
  const all = commandNames().filter((c) => effectiveLevel(st, c) === level);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = all.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE);
  const label = level === '0' ? 'Public' : level === 'd' ? 'Permissions Discord' : `Perm ${level}`;
  const body = slice.length ? slice.map((c) => {
    const extra = (st.specific[c] || []).length ? ` (+${st.specific[c].length} accès spécifique${st.specific[c].length > 1 ? 's' : ''})` : '';
    return `${prefix}${c}${extra}`;
  }).join('\n') : 'Aucune commande';

  const select = new StringSelectMenuBuilder().setCustomId(`pm_sel:${userId}`).setPlaceholder('Fais un choix').addOptions(
    { label: 'Public', value: '0' },
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ label: `Perm ${n}`, value: String(n) })),
    { label: 'Permissions Discord', value: 'd', description: 'Commandes sans niveau, réservées par les permissions Discord' },
  );
  const nav = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pm_prev:${userId}:${level}:${p}`).setLabel('◀').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId(`pm_page:${userId}`).setLabel(`${p + 1}/${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`pm_next:${userId}:${level}:${p}`).setLabel('▶').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1),
  );
  return container([
    '## 📋 Liste des commandes par permissions',
    '*Les paramètres peuvent être des mentions, ou des IDs*\n*Si ce ne sont pas des mentions ils doivent être séparés par `,`*',
    '---',
    `__**${label}**__\n${body}`,
  ], [new ActionRowBuilder().addComponents(select), nav]);
}

async function onInteraction(interaction) {
  const parts = interaction.customId.split(':');
  const action = parts[0].slice(3);
  if (interaction.user.id !== parts[1]) {
    return interaction.reply({ content: "Ce menu ne t'appartient pas.", flags: MessageFlags.Ephemeral });
  }
  const prefix = require('./owner').guildPrefix(interaction.guildId);
  if (action === 'sel') return interaction.update(renderHelpAll(interaction.guild, parts[1], interaction.values[0], 0, prefix));
  if (action === 'prev') return interaction.update(renderHelpAll(interaction.guild, parts[1], parts[2], Number(parts[3]) - 1, prefix));
  if (action === 'next') return interaction.update(renderHelpAll(interaction.guild, parts[1], parts[2], Number(parts[3]) + 1, prefix));
}

// ---------- Sauvegardes de configuration ----------
function snapshot(guildId) {
  const st = state(guildId);
  return JSON.parse(JSON.stringify({ grants: st.grants, levels: st.levels, specific: st.specific, public: st.public }));
}
function applySnapshot(guildId, snap) {
  const st = state(guildId);
  st.grants = snap.grants || {};
  st.levels = snap.levels || {};
  st.specific = snap.specific || {};
  st.public = snap.public || { enabled: true, channels: {} };
  save();
}
const configs = (guildId) => store.get(guildId, CONFIGS_KEY, {});

module.exports = {
  EXEMPT, state, save, parseLevel, parseTargets, mention, mentionId, isOwnerLike, memberLevel, isKnownCommand, commandNames,
  check, deny, denySlash, renderPerm, renderHelpAll, onInteraction, snapshot, applySnapshot, configs,
  run: permctx.run, isBypass: permctx.isBypass,
};
