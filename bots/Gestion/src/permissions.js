const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags,
} = require('discord.js');
const store = require('./store');
const botconfig = require('./botconfig');
const owners = require('./owners');
const buyers = require('./buyers');
const permctx = require('./permctx');
const globalcfg = require('./globalcfg');
const { card, td, sep, V2, ContainerBuilder, ephemeral } = require('./ui');

const KEY = 'perms';
const CONFIGS_KEY = 'permconfigs';
const NO_MENTIONS = { parse: [] };
const PAGE_SIZE = 12;
const MAX_LEVEL = 11;
const GESTION_LEVEL = 12; // +setperm gestion @role : accès à tous les niveaux 1-11 et aux commandes « Gestion »
const ADMIN_LEVEL = 13; // +setperm admin @role : accès à tout, y compris les commandes « Perm Admin »
// Commandes toujours accessibles (consultation des permissions)
const EXEMPT = new Set(['help', 'helpall', 'perm', 'permmode']);
const EXTRA_COMMANDS = ['prison', 'jail', 'unjail', 'ticket', 'claim', 'unclaim', 'close', 'reopen', 'rename', 'transcript', 'stars', 'ticketadd', 'ticketremove', 'modmail', 'reply', 'closemail', 'rolemenu', 'msgrole', 'afk', 'clearafk', 'clearemojis', 'create', 'delete', 'sticky', 'delsticky', 'editsticker', 'emojirename', 'firstmessage', 'hideall', 'unhideall', 'lockall', 'unlockall', 'lockreact', 'unlockreact', 'permpic', 'unpermpic', 'permpicall', 'unpermpicall', 'modchannel', 'norenew', 'piconly', 'sync', 'autothread', 'threadmessage', 'addrole', 'delrole', 'antiaddrole', 'antibanrole', 'antidelrole', 'noderank', 'roleboosters', 'autoroles', 'createrole', 'deleterole', 'editrole', 'nickrole', 'limitrole', 'rolesave', 'temprole', 'untemprole', 'protectrole', 'wl'];
const DEFAULT_MESSAGE = "Tu n'as pas la permission d'utiliser cette commande.";

function state(guildId) {
  const s = store.get(guildId, KEY, {});
  s.mode = s.mode === 'setup' ? 'setup' : 'discord';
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
// Mode des permissions : « discord » (par défaut) ou « setup » (seules les permissions setup comptent).
function modeOf(guildId) {
  return store.peek(guildId, KEY)?.mode === 'setup' ? 'setup' : 'discord';
}

// ---------- Outils ----------
const slashDefs = () => require('./slash').defs;
function commandNames() {
  return [...new Set([...Object.keys(slashDefs()), ...EXTRA_COMMANDS, ...require('./levelcmds').COMMANDS, 'container', 'soutien', 'ghostping', 'compteur', 'honeypot', 'signmenu', 'joinsettings', 'variables', ...require('./owner').OWNER_COMMANDS, ...require('./owner').CONFIG_COMMANDS])].sort();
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
  const def = slashDefs()[cmd];
  return !!def && !def.perms;
}

function parseLevel(token) {
  const w = String(token || '').trim().toLowerCase().replace(/^["'`]+|["'`]+$/g, '').replace(/\s+/g, ' ');
  if (w === 'gestion' || w === 'gestions' || w === 'perm gestion' || w === 'permgestion') return GESTION_LEVEL;
  if (w === 'admin' || w === 'permadmin' || w === 'perm admin' || w === 'perm-admin' || w === 'perm_admin' || w === 'administrateur') return ADMIN_LEVEL;
  const m = w.match(/^(?:public|perm\s*)?(\d{1,2})?$/);
  if (!m) return null;
  if (w === 'public') return 0;
  return m[1] === undefined || Number(m[1]) > MAX_LEVEL ? null : Number(m[1]);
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
  if (isOwnerLike(guild, userId)) return ADMIN_LEVEL;
  const s = state(guild.id);
  let level = 0;
  for (let n = 1; n <= ADMIN_LEVEL; n++) {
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
  const setupMode = modeOf(guild.id) === 'setup';
  if (isOwnerLike(guild, user.id)) return setupMode ? { ok: true, bypass: true } : { ok: true };
  if (setupMode && !isKnownCommand(cmd)) return { ok: true };
  const s = store.peek(guild.id, KEY);
  if (!s) return { ok: true };
  const st = state(guild.id);
  const isAdmin = !setupMode && !!member?.permissions?.has('Administrator');

  if (st.blocked.length && st.blocked.includes(channel?.id) && !isAdmin) return { ok: false, reason: 'block' };
  if (st.blockedCmds[cmd]?.includes(channel?.id) && !isAdmin) return { ok: false, reason: 'block' };

  // Une règle propre à l'action (« blvoc add » réglée sur Perm 3) passe avant celle de la commande.
  const key = ctx.action ? `${cmd} ${ctx.action}` : null;
  if (key && (st.levels[key] !== undefined || st.specific[key]?.length)) {
    const named = (st.specific[key] || []).some((id) => id === user.id || member?.roles?.cache?.has(id));
    const rule = st.levels[key];
    if (named || rule === 0 || (rule !== undefined && memberLevel(guild, member, user.id) >= rule)) return { ok: true, bypass: true, only: key };
    return { ok: false, reason: 'perm' };
  }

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
  if (setupMode) {
    // Mode setup : les permissions Discord (Administrateur, Gérer les rôles…) ne donnent plus accès.
    if (EXEMPT.has(cmd)) return { ok: true };
    if (publicByDefault(cmd)) {
      if (publicAllowed(guild.id, channel?.id) || level >= 1) return { ok: true };
      return { ok: false, reason: 'public' };
    }
    // Commande sans niveau en mode setup : inaccessible (sauf owner/buyer et accès spécifique).
    return { ok: false, reason: 'perm' };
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
  const c = new ContainerBuilder().addTextDisplayComponents(td(text));
  const sent = await message.channel.send({ components: [c], flags: V2, allowedMentions: { users: [message.author.id] } }).catch(() => null);
  const delay = state(message.guild.id).noperm.delay;
  if (sent && delay > 0) setTimeout(() => sent.delete().catch(() => {}), delay * 1000);
}

async function denySlash(i, verdict, cmd) {
  if (verdict.reason === 'block') {
    return i.reply(ephemeral('Les commandes du bot sont bloquées dans ce salon.'));
  }
  const text = denyText(i.guild, i.user, cmd) || DEFAULT_MESSAGE;
  return i.reply(ephemeral(text));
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
  const blocks = ['## Liste des rôles par permissions', `Mode des permissions : **${modeOf(guild.id) === 'setup' ? 'permissions setup' : 'permissions Discord'}** · \`${prefix}permmode\``];
  const lines = [];
  const row = (label, ids) => `**${label}**\n${ids.length ? ids.map((id) => mentionId(guild, id)).join(' ') : 'Aucun'}`;
  for (let n = 1; n <= MAX_LEVEL; n++) lines.push(row(`Permission ${n}`, st.grants[n] || []));
  lines.push(row('Gestions', st.grants[GESTION_LEVEL] || []));
  lines.push(row('Perm Admin', st.grants[ADMIN_LEVEL] || []));
  blocks.push(lines.join('\n\n'));
  blocks.push(`-# Voir ${prefix}helpall pour voir les commandes auxquelles chaque permission donne accès`);
  return container(blocks);
}

function effectiveLevel(st, cmd) {
  if (st.levels[cmd] !== undefined) return String(st.levels[cmd]);
  if (publicByDefault(cmd)) return '0';
  return st.mode === 'setup' ? 'none' : 'd';
}

// Type « liste » de +helpall : toutes les permissions sur une seule page, sans sélecteur.
function renderHelpAllList(guild, prefix = '+', skipPublic = false) {
  const st = state(guild.id);
  const groups = new Map();
  for (const c of commandNames()) {
    const lvl = effectiveLevel(st, c);
    if (!groups.has(lvl)) groups.set(lvl, []);
    groups.get(lvl).push(c);
  }
  const order = ['0', ...Array.from({ length: ADMIN_LEVEL }, (_, k) => String(k + 1)), 'd'];
  const labelOf = (lvl) => (lvl === '0' ? 'Public' : lvl === 'd' ? 'Permissions Discord' : lvl === String(GESTION_LEVEL) ? 'Gestions' : lvl === String(ADMIN_LEVEL) ? 'Perm Admin' : `Permission ${lvl}`);
  // Les commandes des autres bots ouvertes à cette perm viennent à la suite, comme dans le menu.
  const others = (lvl) => (/^\d+$/.test(lvl) && globalThis.__glowPermBots?.lines(guild.client, guild.id, Number(lvl))) || [];
  // Discord s'arrête à 4000 caractères par message : les listes trop longues sont coupées, avec le nombre de commandes en plus.
  let cap = 3600;
  const cut = (names) => {
    let n = 0, size = 0;
    while (n < names.length && (size += names[n].length + 2) <= cap) n++;
    return n < names.length ? `${names.slice(0, n).join(', ')} et ${names.length - n} de plus` : names.join(', ');
  };
  const line = (lvl, list) => `**${labelOf(lvl)}**\n> → ${cut([...list.map((c) => `${prefix}${c}`), ...others(lvl)]) || 'Aucune commande'}`;
  // Sans Public : toutes les permissions de 1 à Perm Admin, même sans commande.
  const shown = skipPublic ? order.filter((lvl) => lvl !== '0' && (lvl !== 'd' || groups.get('d'))) : order.filter((lvl) => groups.get(lvl) || others(lvl).length);
  const draw = () => shown.map((lvl) => line(lvl, groups.get(lvl) || []));
  let blocks = draw();
  while (cap > 200 && blocks.join('').length > 3700) { cap -= 200; blocks = draw(); }
  if (!blocks.length) blocks.push('Aucune commande');
  return container([
    '## Liste des commandes par permissions',
    '---',
    ...blocks,
    '---',
    `-# Tape \`${prefix}sethelpall menu\` pour revenir au sélecteur`,
  ]);
}

function renderHelpAll(guild, userId, level = '0', page = 0, prefix = '+', skipPublic = false) {
  const st = state(guild.id);
  // Réglé par serveur ; l'ancien réglage, commun à tous les serveurs, sert de départ.
  if ((st.helpAll || globalcfg.get().helpAllType) === 'liste') return renderHelpAllList(guild, prefix, true);
  // Les commandes des autres bots ouvertes à cette perm viennent à la suite.
  const others = level === 'd' || level === 'none' ? [] : (globalThis.__glowPermBots?.lines(guild.client, guild.id, Number(level)) || []).map((text) => ({ text }));
  const all = [...commandNames().filter((c) => effectiveLevel(st, c) === level), ...others];
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = all.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE);
  const label = level === '0' ? 'Public' : level === 'd' ? 'Permissions Discord' : level === String(GESTION_LEVEL) ? 'Gestions' : level === String(ADMIN_LEVEL) ? 'Perm Admin' : `Perm ${level}`;
  const body = slice.length ? slice.map((c) => {
    if (c.text) return c.text;
    const extra = (st.specific[c] || []).length ? ` (+${st.specific[c].length} accès spécifique${st.specific[c].length > 1 ? 's' : ''})` : '';
    return `${prefix}${c}${extra}`;
  }).join('\n') : 'Aucune commande';

  const select = new StringSelectMenuBuilder().setCustomId(`pm_sel:${userId}`).setPlaceholder('Fais un choix').addOptions(
    { label: 'Public', value: '0' },
    ...Array.from({ length: MAX_LEVEL }, (_, k) => k + 1).map((n) => ({ label: `Perm ${n}`, value: String(n) })),
    { label: 'Gestions', value: String(GESTION_LEVEL), description: 'Rôles gestion : accès aux commandes Gestions' },
    { label: 'Perm Admin', value: String(ADMIN_LEVEL), description: 'Rôles admin : accès à toutes les commandes' },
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

// Panneau des autres bots (+permbots) : les écrans viennent du manager, la présentation est celle de ce bot.
function renderOthers({ title, body, rows }) {
  return { components: [card(null, [`## ${title}`, body, ...(rows.length ? ['-'] : [])], rows)], flags: V2, allowedMentions: NO_MENTIONS };
}
function onOthers(interaction) {
  const next = globalThis.__glowPermBots?.onInteraction(interaction) || { error: 'Indisponible pour le moment.' };
  return next.error ? interaction.reply(ephemeral(next.error)) : interaction.update(renderOthers(next));
}

async function onInteraction(interaction) {
  const parts = interaction.customId.split(':');
  const action = parts[0].slice(3);
  if (interaction.user.id !== parts[1]) {
    return interaction.reply(ephemeral("Ce menu ne t'appartient pas."));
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
  EXEMPT, MAX_LEVEL, GESTION_LEVEL, ADMIN_LEVEL, state, save, modeOf, parseLevel, parseTargets, mention, mentionId, isOwnerLike, memberLevel, isKnownCommand, commandNames, elsewhere,
  check, deny, denySlash, renderPerm, renderHelpAll, renderOthers, onOthers, onInteraction, snapshot, applySnapshot, configs,
  run: permctx.run, isBypass: permctx.isBypass,
};
