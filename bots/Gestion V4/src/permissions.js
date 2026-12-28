const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
} = require('discord.js');
const store = require('./store');
const settings = require('./settings');
const permctx = require('./permctx');
const { payload } = require('./core');
const { sep, V2, td, ContainerBuilder } = require('./ui');

const KEY = 'perms';
const CONFIGS_KEY = 'permconfigs';
const NO_MENTIONS = { parse: [] };
const PAGE_SIZE = 12;
// Commandes toujours accessibles (consultation des permissions)
const EXEMPT = new Set(['help', 'helpall', 'perm']);
const EXTRA_COMMANDS = ['ticket', 'tickets', 'claim', 'unclaim', 'close', 'reopen', 'rename', 'transcript', 'stars', 'ticketadd', 'ticketremove'];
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
const prefixMod = () => require('./prefix');
function defs() {
  return Object.fromEntries(prefixMod().list().map((c) => [c.name, c]));
}
function commandNames() {
  const list = prefixMod().names();
  return [...new Set([...list, ...EXTRA_COMMANDS])].sort();
}
const isKnownCommand = (name) => commandNames().includes(name);
// « -absence », « sanction:absence » : la commande d'un autre bot, réglée par le manager (utils/permbots.js).
// Renvoie { ok, text }, ou null quand c'est une commande de ce bot.
function elsewhere({ client, guild, userId, prefix, raw, ...what }) {
  const others = globalThis.__glowPermBots, word = String(raw || '').trim().toLowerCase(), mine = prefix.toLowerCase();
  if (!others || !word) return null;
  const own = word.startsWith(mine) ? word.slice(mine.length) : word.replace(/^\//, '');
  if (own === 'all' || isKnownCommand(own)) return null;
  const done = others.change({ client, guild, userId, raw: word, ...what });
  if (done) return done;
  if (word.startsWith(mine) || !/^[^a-z0-9/]|:/.test(word)) return null;
  return { ok: false, text: `Aucun de tes bots en ligne ici n’a la commande \`${word}\`. \`${prefix}permbots\` montre ceux que tu peux régler.` };
}

function publicByDefault(cmd) {
  const def = defs()[cmd];
  if (!def || def.perms) return false;
  // Les commandes de gestion verifient leurs permissions Discord elles-memes.
  if (['config', 'features', 'permission', 'protection', 'logs', 'vocal', 'giveaway', 'salons'].includes(def.category)) return false;
  return true;
}

function parseLevel(token) {
  const raw = String(token || '').trim().toLowerCase();
  const m = raw.match(/^(?:public|perm\s*)?(\d)?$/);
  if (!m) return null;
  if (raw === 'public') return 0;
  return m[1] === undefined ? null : Number(m[1]);
}

// Extrait les mentions et IDs d'un texte (separes par des virgules ou des espaces)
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

// Le propriétaire du serveur, et les owners du bot (config.js et /owner add).
function botOwners() {
  const fs = require('fs'); const path = require('path');
  let out = [];
  try { const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'owners.json'), 'utf8')); out = (Array.isArray(r) ? r : r.owners || []).map(String); } catch {}
  try { const c = require(path.join(__dirname, '..', 'config.js')); if (c.ownerId) out.push(String(c.ownerId)); } catch {}
  return out;
}
function isOwnerLike(guild, userId) {
  return !!guild && (userId === guild.ownerId || botOwners().includes(String(userId)));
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

// ---------- Controle d'acces ----------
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

function denyPayload(text) {
  return payload({ title: 'Permission refusée', body: text, footer: '© Glow Bots' });
}

async function deny(message, cmd, verdict) {
  if (verdict.reason === 'block') return;
  const text = denyText(message.guild, message.author, cmd);
  if (!text) return;
  const sent = await message.channel.send({ ...denyPayload(text), allowedMentions: { users: [message.author.id] } }).catch(() => null);
  const delay = state(message.guild.id).noperm.delay;
  if (sent && delay > 0) setTimeout(() => sent.delete().catch(() => {}), delay * 1000);
}

// ---------- Affichages ----------
const container = (parts, rows = []) => {
  const c = new ContainerBuilder();
  parts.forEach((p) => {
    if (p === '---') c.addSeparatorComponents(sep());
    else c.addTextDisplayComponents(td(p));
  });
  for (const r of rows) c.addActionRowComponents(r);
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(td('-# © Glow Bots'));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
};

function renderPerm(guild, prefix = '+') {
  const st = state(guild.id);
  const blocks = ['## Liste des rôles par permissions'];
  const lines = [];
  for (let n = 0; n <= 9; n++) {
    const ids = n === 0 ? [] : (st.grants[n] || []);
    if (n >= 4 && !ids.length) continue;
    const label = n === 0 ? 'Public' : `Perm${n}`;
    lines.push(`**${label}**\n${ids.length ? ids.map((id) => mentionId(guild, id)).join(' ') : 'Aucun'}`);
  }
  blocks.push(lines.join('\n\n'));
  blocks.push(`-# Voir ${prefix}helpall pour voir les commandes auxquelles chaque permission donne acces`);
  return container(blocks);
}

function effectiveLevel(st, cmd) {
  if (st.levels[cmd] !== undefined) return String(st.levels[cmd]);
  return publicByDefault(cmd) ? '0' : 'd';
}

function renderHelpAll(guild, userId, level = '0', page = 0, prefix = '+') {
  const st = state(guild.id);
  // Les commandes des autres bots ouvertes à cette perm viennent à la suite.
  const others = level === 'd' ? [] : (globalThis.__glowPermBots?.lines(guild.client, guild.id, Number(level)) || []).map((text) => ({ text }));
  const all = [...commandNames().filter((c) => effectiveLevel(st, c) === level), ...others];
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = all.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE);
  const label = level === '0' ? 'Public' : level === 'd' ? 'Permissions Discord' : `Perm ${level}`;
  const body = slice.length ? slice.map((c) => {
    if (c.text) return c.text;
    const extra = (st.specific[c] || []).length ? ` (+${st.specific[c].length} acces specifique${st.specific[c].length > 1 ? 's' : ''})` : '';
    return `${prefix}${c}${extra}`;
  }).join('\n') : 'Aucune commande';

  const select = new StringSelectMenuBuilder().setCustomId(`pm_sel:${userId}`).setPlaceholder('Fais un choix').addOptions(
    { label: 'Public', value: '0', default: level === '0' },
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ label: `Perm ${n}`, value: String(n), default: level === String(n) })),
    { label: 'Permissions Discord', value: 'd', description: 'Commandes sans niveau, reservees par les permissions Discord', default: level === 'd' },
  );
  const nav = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pm_prev:${userId}:${level}:${p}`).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId(`pm_page:${userId}`).setLabel(`${p + 1}/${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`pm_next:${userId}:${level}:${p}`).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1),
  );
  return container([
    '## Liste des commandes par permissions',
    '*Les parametres peuvent etre des mentions, ou des IDs*\n*Si ce ne sont pas des mentions ils doivent etre separes par `,`*',
    '---',
    `**${label}**\n${body}`,
  ], [new ActionRowBuilder().addComponents(select), nav]);
}

// Panneau des autres bots (+permbots) : les écrans viennent du manager, la présentation est celle de ce bot.
const renderOthers = (screen) => payload({ ...screen, color: null });
function onOthers(interaction) {
  const next = globalThis.__glowPermBots?.onInteraction(interaction) || { error: 'Indisponible pour le moment.' };
  return next.error ? interaction.reply(payload({ body: next.error, color: null, ephemeral: true })) : interaction.update(renderOthers(next));
}

async function onInteraction(interaction) {
  const parts = interaction.customId.split(':');
  const action = parts[0].slice(3);
  if (interaction.user.id !== parts[1]) {
    return interaction.reply(payload({ title: 'Accès refusé', body: "Ce menu ne t'appartient pas.", ephemeral: true }));
  }
  const prefix = settings.getPrefix(interaction.guildId || interaction.guild?.id);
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
  EXEMPT, state, save, parseLevel, parseTargets, mention, mentionId, isOwnerLike, memberLevel, isKnownCommand, commandNames, elsewhere,
  check, deny, denyPayload, renderPerm, renderHelpAll, renderOthers, onOthers, onInteraction, snapshot, applySnapshot, configs,
  run: permctx.run, isBypass: permctx.isBypass,
};
