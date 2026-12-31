const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  SectionBuilder, ThumbnailBuilder, TextDisplayBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  LabelBuilder, FileUploadBuilder, ActivityType, PermissionFlagsBits, MessageFlags, Routes, ChannelType,
} = require('discord.js');
const globalcfg = require('./globalcfg');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');
const botconfig = require('./botconfig');
const { td, sep, V2, ContainerBuilder } = require('./ui');

const NOMENT = { parse: [] };
const ID = /^\d{17,20}$/;
const PAGE = 10;
// Les bots perso (donnés par un manager revendeur) n'ont ni bouton ni commande support.
const SUPPORT = botconfig.get().noSupport ? '' : 'https://discord.gg/glowbots';
const DEFAULT_NAME = 'Glow Bots';

// ---------- Aides ----------
const botName = () => {
  const n = globalcfg.get().botName;
  return (typeof n === 'string' && n.trim() ? n.trim() : DEFAULT_NAME).slice(0, 40);
};
const isStaff = (userId) => owners.isOwner(userId) || buyers.isBuyer(userId);
const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });
const globalPrefix = () => globalcfg.get().prefix || botconfig.get().prefix || '+';
const guildPrefix = (guildId) => (guildId && store.peek(guildId, 'prefix')?.value) || globalPrefix();

function reply(message, lines, rows = []) {
  const c = new ContainerBuilder().addTextDisplayComponents(td(Array.isArray(lines) ? lines.join('\n') : String(lines)));
  for (const r of rows) c.addActionRowComponents(r);
  return message.channel.send({ components: [c], flags: V2, allowedMentions: NOMENT }).catch((e) => console.error(e));
}

function panel(title, lines) {
  const c = new ContainerBuilder().addTextDisplayComponents(td(`## ${require('./icons')(title)}`)).addSeparatorComponents(sep());
  c.addTextDisplayComponents(td(lines.join('\n')));
  return c;
}

async function resolveUser(client, token) {
  const id = String(token || '').replace(/[<@!>]/g, '');
  if (!ID.test(id)) return null;
  return client.users.fetch(id).catch(() => null);
}

function parseDuration(str) {
  const m = String(str || '').trim().toLowerCase().match(/^(\d+)\s*(s|sec|m|min|h|j|d)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] || 's';
  const mult = { s: 1, sec: 1, m: 60, min: 60, h: 3600, j: 86400, d: 86400 }[unit];
  return n * mult;
}

const NAMED_COLORS = {
  rouge: 0xED4245, bleu: 0x3498DB, vert: 0x57F287, jaune: 0xFEE75C, orange: 0xE67E22, violet: 0x9B59B6,
  rose: 0xFF69B4, noir: 0x000001, blanc: 0xFFFFFF, gris: 0x99AAB5, cyan: 0x1ABC9C, marron: 0x8B4513,
};
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

// Retourne { value } (null = aucune couleur) ou null si l'argument est invalide
function parseColorArg(arg) {
  const a = String(arg || '').trim().toLowerCase();
  if (a === 'default' || a === 'defaut' || a === 'aucune' || a === 'none') return { value: null };
  if (a === 'discord') return { value: 0x5865F2 };
  if (a === 'random') return { value: Math.floor(Math.random() * 0xFFFFFF) };
  if (NAMED_COLORS[a]) return { value: NAMED_COLORS[a] };
  const m = a.replace(/^#|^0x/, '').match(/^[0-9a-f]{6}$/);
  return m ? { value: parseInt(m[0], 16) } : null;
}

const colorLabel = (n) => (n === null || n === undefined ? 'aucune' : hex(n));

// ---------- Blacklist globale ----------
const bl = () => globalcfg.get().blacklist;

async function banEverywhere(client, user, reason) {
  let done = 0; let failed = 0;
  for (const guild of client.guilds.cache.values()) {
    try { await guild.members.ban(user.id, { reason: `Blacklist : ${reason}`.slice(0, 500) }); done++; } catch { failed++; }
  }
  return { done, failed };
}

async function unbanEverywhere(client, userId) {
  let done = 0; let failed = 0;
  for (const guild of client.guilds.cache.values()) {
    const banned = await guild.bans.fetch(userId).catch(() => null);
    if (!banned) continue;
    try { await guild.members.unban(userId, 'Retiré de la blacklist'); done++; } catch { failed++; }
  }
  return { done, failed };
}

function blacklistPage(page) {
  const entries = Object.entries(bl());
  const pages = Math.max(1, Math.ceil(entries.length / PAGE));
  const p = Math.min(Math.max(page, 0), pages - 1);
  const slice = entries.slice(p * PAGE, p * PAGE + PAGE);
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('**Liste des utilisateurs blacklistés**'))
    .addTextDisplayComponents(td(slice.map(([id, e]) => `**${e.tag || 'Inconnu'}** (${id})`).join('\n') || 'Aucun utilisateur.'))
    .addTextDisplayComponents(td(`-# Page ${p + 1}/${pages}`));
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ow_bl:0:first').setEmoji('⏮️').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId(`ow_bl:${p - 1}:prev`).setEmoji('◀️').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId(`ow_bl:${p + 1}:next`).setEmoji('▶️').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1),
    new ButtonBuilder().setCustomId(`ow_bl:${pages - 1}:last`).setEmoji('⏭️').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1),
  );
  return { components: [c, row], flags: V2, allowedMentions: NOMENT };
}

async function cmdBlacklist(message, args) {
  const sub = args[0]?.toLowerCase();
  if (!sub || sub === 'list') {
    if (!Object.keys(bl()).length) return reply(message, 'La blacklist est vide');
    return message.channel.send(blacklistPage(0));
  }
  if (sub === 'clear') {
    const ids = Object.keys(bl());
    if (!ids.length) return reply(message, 'La blacklist est vide');
    for (const id of ids) await unbanEverywhere(message.client, id);
    globalcfg.set({ blacklist: {} });
    return reply(message, `${ids.length} utilisateur(s) retiré(s) de la blacklist et débanni(s) des serveurs`);
  }
  const user = await resolveUser(message.client, args[0]);
  if (!user) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}blacklist <@user/ID/list/clear> [raison]\``);
  if (owners.isOwner(user.id) || buyers.isBuyer(user.id) || user.id === message.client.user.id) {
    return reply(message, 'Tu ne peux pas blacklister cet utilisateur.');
  }
  if (bl()[user.id]) return reply(message, `**${user.username}** est déjà dans la blacklist`);
  const reason = args.slice(1).join(' ') || 'Aucune raison';
  const { done, failed } = await banEverywhere(message.client, user, reason);
  bl()[user.id] = { tag: user.username, reason, by: message.author.id, at: Date.now(), banned: done, failed };
  globalcfg.save();
  return reply(message, [
    `**${user.username}** est maintenant dans la blacklist`,
    `Il a été **ban** de ${done} serveur`,
    `Je n'ai pas pu le **ban** de ${failed} serveur`,
  ]);
}

async function cmdBlacklistInfo(message, args) {
  const user = await resolveUser(message.client, args[0]);
  if (!user) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}blacklistinfo <@user/ID>\``);
  const e = bl()[user.id];
  if (!e) return reply(message, `**${user.username}** n'est pas dans la blacklist`);
  const c = panel('Informations de blacklist', [
    `**Utilisateur :** ${user.username} (\`${user.id}\`)`,
    `**Raison :** ${e.reason}`,
    `**Ajouté par :** <@${e.by}>`,
    `**Date :** <t:${Math.floor(e.at / 1000)}:F>`,
    `**Serveurs bannis :** ${e.banned}`,
    `**Bannissements impossibles :** ${e.failed}`,
  ]);
  return message.channel.send({ components: [c], flags: V2, allowedMentions: NOMENT });
}

async function cmdEditBlacklist(message, args) {
  const user = await resolveUser(message.client, args[0]);
  const reason = args.slice(1).join(' ');
  if (!user || !reason) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}editblacklist <@user/ID> <newReason>\``);
  const e = bl()[user.id];
  if (!e) return reply(message, `**${user.username}** n'est pas dans la blacklist`);
  e.reason = reason;
  globalcfg.save();
  return reply(message, `La raison de **${user.username}** a été modifiée`);
}

async function cmdUnblacklist(message, args) {
  const user = await resolveUser(message.client, args[0]);
  if (!user) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}unblacklist <@user/ID>\``);
  if (!bl()[user.id]) return reply(message, `**${user.username}** n'est pas dans la blacklist`);
  delete bl()[user.id];
  globalcfg.save();
  const { done } = await unbanEverywhere(message.client, user.id);
  return reply(message, [`**${user.username}** a été retiré de la blacklist`, `Il a été **déban** de ${done} serveur`]);
}

// Appelée à l'arrivée d'un membre et à l'ajout du bot sur un serveur
async function enforceBlacklist(member) {
  const e = bl()[member.id];
  if (!e) return false;
  try { await member.guild.members.ban(member.id, { reason: `Blacklist : ${e.reason}`.slice(0, 500) }); return true; } catch { return false; }
}

async function onGuildCreate(guild) {
  const ids = Object.keys(bl());
  for (const id of ids) {
    if (guild.members.cache.has(id) || await guild.members.fetch(id).catch(() => null)) {
      await guild.members.ban(id, { reason: `Blacklist : ${bl()[id].reason}`.slice(0, 500) }).catch(() => {});
    }
  }
  await notifyNewGuild(guild);
}

// ---------- Listes blacklist par système ----------
const SYSTEM_LISTS = {
  blacklistlove: { key: 'bl_love', label: 'du système Love' },
  blpic: { key: 'bl_pic', label: "des images" },
  blplainte: { key: 'bl_plainte', label: 'des plaintes' },
  blreport: { key: 'bl_report', label: 'des reports' },
  blsticker: { key: 'bl_sticker', label: 'des stickers' },
};

async function cmdSystemList(message, cmd, args) {
  const { key, label } = SYSTEM_LISTS[cmd];
  const st = store.get(message.guild.id, key, { entries: [] });
  const action = args[0]?.toLowerCase();
  const prefix = guildPrefix(message.guild.id);
  if (!['add', 'remove', 'clear', 'list'].includes(action)) {
    return reply(message, `Utilisation : \`${prefix}${cmd} <add/remove/clear/list> [@user/@role/ID]\``);
  }
  if (action === 'list') {
    const lines = st.entries.map((e) => `• ${e.type === 'role' ? `<@&${e.id}>` : `<@${e.id}>`} (\`${e.id}\`)`);
    return reply(message, [`**Blacklist ${label}**`, lines.join('\n') || 'Aucune entrée.']);
  }
  if (action === 'clear') {
    const n = st.entries.length;
    st.entries = [];
    store.save();
    return reply(message, `${n} entrée(s) supprimée(s) de la blacklist ${label}`);
  }
  const raw = args[1] || '';
  const roleId = raw.match(/^<@&(\d+)>$/)?.[1];
  const userId = raw.match(/^<@!?(\d+)>$/)?.[1];
  const bare = ID.test(raw) ? raw : null;
  const id = roleId || userId || bare;
  if (!id) return reply(message, `Utilisation : \`${prefix}${cmd} ${action} <@user/@role/ID>\``);
  const type = roleId ? 'role' : userId ? 'user' : message.guild.roles.cache.has(id) ? 'role' : 'user';
  const idx = st.entries.findIndex((e) => e.id === id);
  if (action === 'add') {
    if (idx !== -1) return reply(message, 'Cette entrée est déjà dans la blacklist.');
    st.entries.push({ id, type });
    store.save();
    return reply(message, `${type === 'role' ? `<@&${id}>` : `<@${id}>`} a été ajouté à la blacklist ${label}`);
  }
  if (idx === -1) return reply(message, "Cette entrée n'est pas dans la blacklist.");
  st.entries.splice(idx, 1);
  store.save();
  return reply(message, `${type === 'role' ? `<@&${id}>` : `<@${id}>`} a été retiré de la blacklist ${label}`);
}

// Utilisable par les futurs systèmes (Love, images, plaintes, reports, stickers)
function isSystemBlacklisted(guildId, cmd, member) {
  const def = SYSTEM_LISTS[cmd];
  if (!def || !member) return false;
  const st = store.peek(guildId, def.key);
  return !!st?.entries?.some((e) => e.id === member.id || member.roles?.cache?.has(e.id));
}

// ---------- Logs et top des commandes, cooldown ----------
const cmdState = (guildId) => store.get(guildId, 'cmdlog', { enabled: false, channelId: null });
const cooldownState = (guildId) => store.get(guildId, 'cooldown', { enabled: false, seconds: 3 });
const lastUse = new Map();

function checkCooldown(message) {
  if (isStaff(message.author.id)) return 0;
  const st = store.peek(message.guild.id, 'cooldown');
  if (!st?.enabled) return 0;
  const key = `${message.guild.id}:${message.author.id}`;
  const left = (lastUse.get(key) || 0) + st.seconds * 1000 - Date.now();
  if (left > 0) return Math.ceil(left / 1000);
  lastUse.set(key, Date.now());
  return 0;
}

async function logCommand(message, cmd) {
  const g = globalcfg.get();
  g.commandTop[cmd] = (g.commandTop[cmd] || 0) + 1;
  globalcfg.save();
  const st = store.peek(message.guild.id, 'cmdlog');
  if (!st?.enabled || !st.channelId) return;
  const ch = message.guild.channels.cache.get(st.channelId);
  if (!ch?.isTextBased()) return;
  const c = new ContainerBuilder().addTextDisplayComponents(td(`${message.author} a utilisé \`${guildPrefix(message.guild.id)}${cmd}\` dans ${message.channel}`));
  ch.send({ components: [c], flags: V2, allowedMentions: NOMENT }).catch(() => {});
}

async function cmdCmd(message, args) {
  const sub = args[0]?.toLowerCase();
  const prefix = guildPrefix(message.guild.id);
  if (sub === 'top') {
    if (args[1]?.toLowerCase() === 'reset') { globalcfg.set({ commandTop: {} }); return reply(message, 'Le top des commandes a été réinitialisé'); }
    const top = Object.entries(globalcfg.get().commandTop).sort((a, b) => b[1] - a[1]).slice(0, 15);
    return reply(message, ['**Top des commandes**', top.map(([n, v], i) => `${i + 1}. \`${prefix}${n}\` : ${v} utilisation(s)`).join('\n') || 'Aucune commande utilisée.']);
  }
  if (sub === 'log') {
    const st = cmdState(message.guild.id);
    const rest = args.slice(1);
    const chId = rest.map((a) => a.match(/^<#(\d+)>$/)?.[1] || (ID.test(a) ? a : null)).find(Boolean);
    const flag = rest.find((a) => ['on', 'off', 'reset'].includes(a.toLowerCase()))?.toLowerCase();
    if (flag === 'reset') { st.enabled = false; st.channelId = null; store.save(); return reply(message, 'Les logs de commandes ont été réinitialisés'); }
    if (chId) {
      const ch = message.guild.channels.cache.get(chId);
      if (!ch?.isTextBased()) return reply(message, 'Salon introuvable.');
      st.channelId = chId;
    }
    if (flag) st.enabled = flag === 'on';
    else if (chId) st.enabled = true;
    store.save();
    return reply(message, `Logs de commandes : **${st.enabled ? 'activés' : 'désactivés'}**${st.channelId ? ` dans <#${st.channelId}>` : ''}`);
  }
  return reply(message, `Utilisation : \`${prefix}cmd <log/top> [channel] [on/off/reset]\``);
}

async function cmdCooldown(message, args) {
  const st = cooldownState(message.guild.id);
  const sub = args[0]?.toLowerCase();
  if (sub === 'on' || sub === 'off') { st.enabled = sub === 'on'; store.save(); }
  else if (sub === 'time') {
    const s = parseDuration(args[1]);
    if (!s || s > 3600) return reply(message, 'Durée invalide (exemples : `5s`, `2m`, maximum 1h).');
    st.seconds = s; store.save();
  } else if (sub) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}cooldown [on/off/time] [durée]\``);
  return reply(message, `Cooldown global : **${st.enabled ? 'activé' : 'désactivé'}** (${st.seconds}s entre chaque commande)`);
}

// ---------- Valeurs par défaut, préfixes, couleurs ----------
const defaultsState = (guildId) => store.get(guildId, 'defaults', { ban: 86400, clear: 99, mute: 2073600 });

function fmtDuration(s) {
  if (s % 86400 === 0) return `${s / 86400}d`;
  if (s % 3600 === 0) return `${s / 3600}h`;
  if (s % 60 === 0) return `${s / 60}m`;
  return `${s}s`;
}

async function cmdDefault(message, args) {
  const kind = args[0]?.toLowerCase();
  const prefix = guildPrefix(message.guild.id);
  if (!['ban', 'clear', 'mute'].includes(kind) || !args[1]) {
    return reply(message, `Utilisation : \`${prefix}default <ban/clear/mute> <durée/nombre>\``);
  }
  const st = defaultsState(message.guild.id);
  if (kind === 'clear') {
    const n = Number(args[1]);
    if (!Number.isInteger(n) || n < 1 || n > 100) return reply(message, 'Le nombre doit être compris entre 1 et 100.');
    st.clear = n;
  } else {
    const s = parseDuration(args[1]);
    if (!s) return reply(message, 'Durée invalide (exemples : `1h`, `7d`).');
    if (kind === 'ban' && s > 604800) return reply(message, 'Le nettoyage des messages au ban est limité à 7 jours.');
    st[kind] = s;
  }
  store.save();
  const shown = kind === 'clear' ? `${st.clear} messages` : fmtDuration(st[kind]);
  return reply(message, `Valeur par défaut de **${kind}** : ${shown}`);
}

async function cmdPrefix(message, args, global) {
  const p = args[0];
  const cmd = global ? 'mainprefix' : 'prefix';
  if (!p) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}${cmd} <prefix>\``);
  if (p.length > 5) return reply(message, 'Le préfixe ne peut pas dépasser 5 caractères.');
  if (global) globalcfg.set({ prefix: p });
  else { store.set(message.guild.id, 'prefix', { value: p }); }
  return reply(message, global ? `Le préfixe global est maintenant \`${p}\`` : `Le préfixe du serveur est maintenant \`${p}\``);
}

async function cmdColor(message, args, global) {
  const cmd = global ? 'maincolor' : 'color';
  const cur = global ? globalcfg.get().color : store.peek(message.guild.id, 'color')?.value ?? null;
  if (!args[0]) return reply(message, `Couleur actuelle : **${colorLabel(cur)}**\n-# Utilisation : ${guildPrefix(message.guild.id)}${cmd} [default/hex/couleur/random/discord]`);
  const parsed = parseColorArg(args[0]);
  if (!parsed) return reply(message, 'Couleur invalide (default, hex, nom de couleur, random ou discord).');
  if (global) globalcfg.set({ color: parsed.value });
  else store.set(message.guild.id, 'color', { value: parsed.value });
  return reply(message, `Couleur ${global ? 'globale' : 'du serveur'} : **${colorLabel(parsed.value)}**`);
}

async function gifFromPage(url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    const html = await r.text();
    const m = html.match(/https:\/\/media\d*\.tenor\.com\/[^"'\s<>]+?\.gif/) || html.match(/https:\/\/media\d*\.giphy\.com\/media\/[^"'\s<>]+?\.gif/)
      || html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/);
    return m ? (m[1] || m[0]).replace(/&amp;/g, '&') : null;
  } catch { return null; }
}

// Bannière du +help : un lien d'image, une image jointe, « default » (celle de Glow Bots) ou « off » (aucune).
async function cmdHelpBanner(message, args, global) {
  const cmd = global ? 'mainhelpbanner' : 'helpbanner';
  const cur = global ? globalcfg.get().helpBanner : store.peek(message.guild.id, 'helpBanner')?.value;
  const att = message.attachments?.first();
  const arg = (args[0] || '').trim();
  if (!arg && !att) return reply(message, `Bannière actuelle : **${cur === undefined || cur === null ? 'par défaut' : cur === 'off' ? 'aucune' : cur}**\n-# Utilisation : ${guildPrefix(message.guild.id)}${cmd} <lien d'image | image jointe | default | off>`);
  let value;
  if (/^(default|defaut|défaut|reset)$/i.test(arg)) value = null;
  else if (/^(off|aucune|none)$/i.test(arg)) value = 'off';
  else if (att && att.contentType?.startsWith('image/')) value = att.url;
  else if (/^https:\/\/(www\.)?(tenor\.com|giphy\.com)\//i.test(arg)) {
    // Un GIF envoyé depuis le clavier de Discord (surtout sur téléphone) est un lien de page Tenor ou Giphy : on prend le vrai fichier.
    value = await gifFromPage(arg);
    if (!value) return reply(message, 'Je n’arrive pas à lire ce GIF. Envoie-le en fichier joint, ou un lien qui finit par .gif.');
  }
  else if (/^https:\/\/\S+$/i.test(arg)) value = arg;
  else return reply(message, 'Donne un lien d’image qui commence par https://, joins une image, ou écris default ou off.');
  if (global) globalcfg.set({ helpBanner: value });
  else store.set(message.guild.id, 'helpBanner', { value });
  const tip = att ? '\n-# Discord peut faire expirer les liens d’images jointes : un lien d’hébergeur (imgur…) dure plus longtemps.' : '';
  return reply(message, `Bannière du help ${global ? 'globale' : 'du serveur'} : **${value === null ? 'par défaut' : value === 'off' ? 'aucune' : 'changée'}**${tip}`);
}

/** La bannière à afficher : celle du serveur, sinon la globale, sinon `undefined` (celle de base). `null` = aucune. */
function helpBannerFor(guildId) {
  const local = guildId ? store.peek(guildId, 'helpBanner')?.value : undefined;
  const v = local !== undefined && local !== null ? local : globalcfg.get().helpBanner;
  if (v === 'off') return null;
  return v || undefined;
}

function accentFor(guildId) {
  const local = guildId ? store.peek(guildId, 'color')?.value : undefined;
  if (local !== undefined && local !== null) return local;
  return globalcfg.get().color;
}

// Nom affiché dans le help (et les pieds de page du bot).
async function cmdBotName(message, args) {
  const prefix = guildPrefix(message.guild.id);
  const arg = args.join(' ').trim();
  if (!arg) return reply(message, `Nom affiché dans le help : **${botName()}**\n-# Utilisation : \`${prefix}botname <nom>\` (ou \`default\` pour remettre le nom d'origine)`);
  if (/^(default|defaut|défaut|reset)$/i.test(arg)) {
    globalcfg.set({ botName: null });
    return reply(message, `Nom du help remis par défaut : **${botName()}**`);
  }
  const name = arg.replace(/\s+/g, ' ').slice(0, 40);
  globalcfg.set({ botName: name });
  return reply(message, `Le bot s'appelle maintenant **${name}** dans le help`);
}

// ---------- Commandes serveur ----------
async function cmdLeave(message, args) {
  const guild = message.client.guilds.cache.get(args[0]);
  if (!guild) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}leave <ID>\` (serveur introuvable)`);
  const name = guild.name;
  await reply(message, `Je quitte le serveur **${name}**`);
  await guild.leave().catch(() => {});
}

async function cmdDm(message, args) {
  const user = await resolveUser(message.client, args[0]);
  const text = args.slice(1).join(' ');
  if (!user || !text) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}dm [@user/ID] <message>\``);
  const sent = await user.send({ content: text.slice(0, 2000), allowedMentions: NOMENT }).catch(() => null);
  return reply(message, sent ? `Message envoyé à **${user.username}**` : `Impossible d'envoyer un message privé à **${user.username}**`);
}

const DANGEROUS = {
  ban: 'BanMembers', guild: 'ManageGuild', role: 'ManageRoles', kick: 'KickMembers', admin: 'Administrator',
  move: 'MoveMembers', mute: 'MuteMembers', deaf: 'DeafenMembers', everyone: 'MentionEveryone', webhook: 'ManageWebhooks',
};

async function cmdPermDesac(message, args) {
  const wanted = args.map((a) => a.toLowerCase()).filter((a) => DANGEROUS[a]);
  if (!wanted.length) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}permdesac <${Object.keys(DANGEROUS).join('/')}>\``);
  const flags = wanted.map((w) => PermissionFlagsBits[DANGEROUS[w]]);
  const me = message.guild.members.me;
  let changed = 0; let skipped = 0;
  for (const role of message.guild.roles.cache.values()) {
    if (role.managed) continue;
    if (!flags.some((f) => role.permissions.has(f))) continue;
    if (role.id !== message.guild.id && role.position >= me.roles.highest.position) { skipped++; continue; }
    let perms = role.permissions;
    for (const f of flags) perms = perms.remove(f);
    try { await role.setPermissions(perms, `permdesac par ${message.author.tag}`); changed++; } catch { skipped++; }
  }
  return reply(message, [`Permission(s) **${wanted.join(', ')}** désactivée(s) sur ${changed} rôle(s)`, skipped ? `${skipped} rôle(s) n'ont pas pu être modifiés` : '']);
}

async function cmdSettings(message) {
  const g = message.guild.id;
  const gc = globalcfg.get();
  const d = defaultsState(g);
  const cd = cooldownState(g);
  const code = (v) => `\`${v}\``;
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## ⚙️ Paramètres généraux'))
    .addTextDisplayComponents(td([
      `**Prefix :** ${code(guildPrefix(g))}`,
      `**Couleur :** ${code(colorLabel(accentFor(g)))}`,
      `**Commandes publiques :** ${code('Activé')}`,
    ].join('\n')))
    .addTextDisplayComponents(td('## ⚙️ Paramètres Help & Navigation'))
    .addTextDisplayComponents(td([
      `**Help type :** ${code(gc.helpType)}`,
      `**Page Accueil :** ${code(gc.homePage ? 'activée' : 'désactivée')}`,
    ].join('\n')))
    .addTextDisplayComponents(td('## ⚙️ Paramètres Modération'))
    .addTextDisplayComponents(td([
      `**Default Clear :** ${code(d.clear)}`,
      `**Default Mute :** ${code(fmtDuration(d.mute))}`,
      `**Ban Clear :** ${code(`${d.ban}s`)}`,
      `**Cooldown Global :** ${code(cd.enabled ? `${cd.seconds}s` : 'off')}`,
    ].join('\n')));
  return message.channel.send({ components: [c], flags: V2, allowedMentions: NOMENT });
}

// ---------- +helptype ----------
function renderHelpType() {
  const gc = globalcfg.get();
  const c = panel('Configuration du help', [
    `**Type :** ${gc.helpType === 'menu' ? 'menu déroulant' : 'boutons'}`,
    `**Page Accueil :** ${gc.homePage ? 'activée' : 'désactivée'}`,
  ]);
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ow_ht:type').setLabel(`Type : ${gc.helpType === 'menu' ? 'menu' : 'boutons'}`).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('ow_ht:home').setLabel(`Page Accueil : ${gc.homePage ? 'activée' : 'désactivée'}`).setStyle(ButtonStyle.Secondary),
  ));
  return { components: [c], flags: V2 };
}

// ---------- Statuts ----------
const TYPES = { Playing: ActivityType.Playing, Streaming: ActivityType.Streaming, Listening: ActivityType.Listening, Watching: ActivityType.Watching, Competing: ActivityType.Competing };
const TYPE_LABEL = { Playing: 'En jeu', Streaming: 'En stream', Listening: 'En écoute', Watching: 'Regarde', Competing: 'En compétition' };
const PRESENCE_LABEL = { online: 'En ligne', idle: 'Inactif', dnd: 'Ne pas déranger', invisible: 'Hors ligne' };
const PRESENCE_EMOJI = { online: '🟢', idle: '🟡', dnd: '🔴', invisible: '⚫' };
const TYPE_EMOJI = { Playing: '🎮', Streaming: '🟣', Listening: '🎧', Watching: '👀', Competing: '🏆' };

function applyStatus(client) {
  const s = globalcfg.get().status;
  const activities = [];
  if (s.text) {
    if (s.custom) activities.push({ name: 'Custom Status', type: ActivityType.Custom, state: s.text });
    else if (s.type === 'Streaming') activities.push({ name: s.text, type: ActivityType.Streaming, url: s.url });
    else activities.push({ name: s.text, type: TYPES[s.type] ?? ActivityType.Playing });
  }
  try { client.user.setPresence({ status: s.presence, activities }); } catch (e) { console.error('[status]', e); }
}

let rotationTimer = null;
function syncRotation(client) {
  clearInterval(rotationTimer);
  rotationTimer = null;
  if (!globalcfg.get().rotation) return;
  const order = ['Playing', 'Listening', 'Watching', 'Competing'];
  const mine = rotationTimer = setInterval(() => {
    if (!client.token || client.ws?.destroyed) return clearInterval(mine); // bot arrêté ou relancé
    const s = globalcfg.get().status;
    const next = order[(order.indexOf(s.type) + 1) % order.length];
    s.type = next; s.custom = false;
    applyStatus(client);
  }, 30000);
}

function start(client) {
  applyStatus(client);
  syncRotation(client);
}

function statusCommand(client, patch) {
  const s = globalcfg.get().status;
  Object.assign(s, patch);
  globalcfg.save();
  applyStatus(client);
}

async function cmdStatus(message, cmd, args) {
  const text = args.join(' ');
  const client = message.client;
  const s = globalcfg.get().status;
  switch (cmd) {
    case 'online': case 'idle': case 'dnd': case 'invisible':
      statusCommand(client, { presence: cmd, ...(text ? { text, custom: s.custom && !!text } : {}) });
      return reply(message, `Statut du bot : **${PRESENCE_LABEL[cmd]}**${text ? ` (${text})` : ''}`);
    case 'playto': case 'listen': case 'watch': case 'compet': case 'stream': {
      const type = { playto: 'Playing', listen: 'Listening', watch: 'Watching', compet: 'Competing', stream: 'Streaming' }[cmd];
      if (!text) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}${cmd} [texte]\``);
      statusCommand(client, { type, text, custom: false });
      return reply(message, `Activité du bot : **${TYPE_LABEL[type]}** ${text}`);
    }
    case 'activity':
      if (!text) return reply(message, `Utilisation : \`${guildPrefix(message.guild.id)}activity [texte]\``);
      statusCommand(client, { text, custom: true });
      return reply(message, `Statut personnalisé : ${text}`);
    case 'clearactivity':
      statusCommand(client, { text: '', custom: false });
      return reply(message, "L'activité du bot a été retirée");
  }
}

// ---------- +set ----------
async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Image introuvable.');
  const type = res.headers.get('content-type') || 'image/png';
  return `data:${type.split(';')[0]};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
}

async function applyProfile(client, field, value, guild) {
  if (guild) {
    const body = {};
    if (field === 'name') body.nick = value;
    else if (field === 'pic') body.avatar = await fetchBuffer(value);
    else if (field === 'banner') body.banner = await fetchBuffer(value);
    else if (field === 'bio') body.bio = value;
    await client.rest.patch(Routes.guildMember(guild.id, '@me'), { body });
    return;
  }
  if (field === 'name') await client.user.setUsername(value);
  else if (field === 'pic') await client.user.setAvatar(value);
  else if (field === 'banner') await client.user.setBanner(value);
  else if (field === 'bio') await client.application.edit({ description: value });
}

const FIELD_ALIASES = { name: 'name', nom: 'name', pic: 'pic', pp: 'pic', avatar: 'pic', photo: 'pic', banner: 'banner', banniere: 'banner', bannière: 'banner', bio: 'bio' };

async function cmdSet(message, args) {
  const prefix = guildPrefix(message.guild.id);
  const field = FIELD_ALIASES[args[0]?.toLowerCase()];
  let rest = args.slice(1);
  const serverOnly = rest[rest.length - 1]?.toLowerCase() === 'serveur' || rest[rest.length - 1]?.toLowerCase() === 'server';
  if (serverOnly) rest = rest.slice(0, -1);
  let value = rest.join(' ');
  const attachment = message.attachments.first();
  if ((field === 'pic' || field === 'banner') && attachment) value = attachment.url;
  if (!field || (!value && field !== 'bio')) {
    return reply(message, [
      `Utilisation : \`${prefix}set <name/pic/banner/bio> <valeur> [serveur]\``,
      'Pour une image, donne un lien ou joins un fichier. Ajoute `serveur` à la fin pour ne changer que ce serveur.',
    ]);
  }
  try {
    await applyProfile(message.client, field, value, serverOnly ? message.guild : null);
  } catch (e) {
    return reply(message, `Modification impossible : ${e.message || 'erreur inconnue'}`);
  }
  const names = { name: 'Le nom', pic: 'La photo de profil', banner: 'La bannière', bio: 'La bio' };
  return reply(message, `${names[field]} du bot a été modifié${serverOnly ? ' pour ce serveur' : ''}`);
}

// ---------- +botconfig ----------
function renderBotConfig(client) {
  const gc = globalcfg.get();
  const s = gc.status;
  const name = client.user.username;
  const bio = client.application?.description || 'Aucune biographie configurée';
  const round = (id, emoji, locked = false) => new ButtonBuilder().setCustomId(id).setEmoji(emoji).setStyle(ButtonStyle.Secondary).setDisabled(locked);
  const sectionBtn = (title, value, button) => new SectionBuilder()
    .addTextDisplayComponents(td(`**${title}**\n${value}`)).setButtonAccessory(button);

  const head = new SectionBuilder()
    .addTextDisplayComponents(td(`## ${name} - Profile Builder`))
    .addTextDisplayComponents(td('Configurez rapidement le profil, le statut et l\'activité du bot.'))
    .addTextDisplayComponents(td(`-# Pour configurer un profil pour un serveur précis, utilisez la commande \`${globalPrefix()}set\``))
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(client.user.displayAvatarURL({ extension: 'png', size: 256 })));

  const c = new ContainerBuilder()
    .addSectionComponents(head)
    .addSeparatorComponents(sep())
    .addSectionComponents(sectionBtn('Biographie', bio.slice(0, 300), round('ow_bc:bio', '✏️')))
    .addSectionComponents(sectionBtn('Présence', PRESENCE_LABEL[s.presence], round('ow_bc:presence', PRESENCE_EMOJI[s.presence], true)))
    .addSectionComponents(sectionBtn("Type d'activité", s.custom ? 'Statut personnalisé' : TYPE_LABEL[s.type], round('ow_bc:type', TYPE_EMOJI[s.type] || '🎮', true)))
    .addSectionComponents(sectionBtn('Rotation automatique', gc.rotation ? 'Activée' : 'Désactivée', round('ow_bc:rotation', gc.rotation ? '✅' : '❌')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`**Texte configuré**\n${s.text || 'Aucun texte'}`))
    .addSeparatorComponents(sep())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ow_bc:name').setLabel('Modifier le nom').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ow_bc:avatar').setLabel("Modifier l'avatar").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ow_bc:banner').setLabel('Modifier la bannière').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ow_bc:status').setLabel('Modifier le statut').setStyle(ButtonStyle.Secondary),
    ));
  return { components: [c], flags: V2, allowedMentions: NOMENT };
}

const shortInput = (id, required, extra = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setStyle(extra.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(required);
  if (extra.max) t.setMaxLength(extra.max);
  if (extra.placeholder) t.setPlaceholder(extra.placeholder);
  if (extra.value) t.setValue(String(extra.value).slice(0, extra.max || 4000));
  return t;
};

function botConfigModal(kind, client) {
  const m = (id, title) => new ModalBuilder().setCustomId(id).setTitle(title);
  const lbl = (text) => new LabelBuilder().setLabel(text);
  switch (kind) {
    case 'bio':
      return m('ow_bcm:bio', 'Profile builder').addLabelComponents(
        lbl('Nouvelle bio du bot').setTextInputComponent(shortInput('bio', true, { paragraph: true, max: 400, value: client.application?.description })));
    case 'name':
      return m('ow_bcm:name', 'Profile builder').addLabelComponents(
        lbl('Nouveau nom du bot').setTextInputComponent(shortInput('name', true, { max: 32, value: client.user.username })));
    case 'avatar':
      return m('ow_bcm:avatar', 'Profile builder').addLabelComponents(
        lbl('Nouvel avatar').setFileUploadComponent(new FileUploadBuilder().setCustomId('file').setMinValues(1).setMaxValues(1).setRequired(true)));
    case 'banner':
      return m('ow_bcm:banner', 'Profile builder').addLabelComponents(
        lbl('Nouvelle bannière').setFileUploadComponent(new FileUploadBuilder().setCustomId('file').setMinValues(1).setMaxValues(1).setRequired(true)));
    case 'status': {
      const s = globalcfg.get().status;
      const opt = (v, l, cur) => new StringSelectMenuOptionBuilder().setValue(v).setLabel(l).setDefault(cur === v);
      return m('ow_bcm:status', 'Profil du bot').addLabelComponents(
        lbl('Type de statut').setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('presence').setPlaceholder('Choisissez le statut')
          .addOptions(...Object.entries(PRESENCE_LABEL).map(([v, l]) => opt(v, l, s.presence)))),
        lbl("Type d'activité").setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('type').setPlaceholder("Choisissez l'activité")
          .addOptions(...Object.entries(TYPE_LABEL).map(([v, l]) => opt(v, l, s.type)))),
        lbl('Texte du statut').setTextInputComponent(shortInput('text', false, { max: 128, placeholder: 'Exemple : +help', value: s.text })),
      );
    }
  }
  return null;
}

async function onBotConfig(interaction) {
  const client = interaction.client;
  const action = interaction.customId.split(':')[1];
  const gc = globalcfg.get();
  const s = gc.status;
  if (action === 'presence') {
    const order = Object.keys(PRESENCE_LABEL);
    s.presence = order[(order.indexOf(s.presence) + 1) % order.length];
    globalcfg.save(); applyStatus(client);
    return interaction.update(renderBotConfig(client));
  }
  if (action === 'type') {
    const order = Object.keys(TYPE_LABEL);
    s.type = order[(order.indexOf(s.type) + 1) % order.length]; s.custom = false;
    globalcfg.save(); applyStatus(client);
    return interaction.update(renderBotConfig(client));
  }
  if (action === 'rotation') {
    gc.rotation = !gc.rotation;
    globalcfg.save(); syncRotation(client);
    return interaction.update(renderBotConfig(client));
  }
  const modal = botConfigModal(action, client);
  if (modal) return interaction.showModal(modal);
}

async function onBotConfigModal(interaction) {
  const client = interaction.client;
  const kind = interaction.customId.split(':')[1];
  const f = interaction.fields;
  try {
    if (kind === 'bio') await client.application.edit({ description: f.getTextInputValue('bio') });
    else if (kind === 'name') await client.user.setUsername(f.getTextInputValue('name'));
    else if (kind === 'avatar' || kind === 'banner') {
      const file = f.getUploadedFiles('file')?.first();
      if (!file) return interaction.reply(ephemeral('Aucun fichier reçu.'));
      if (file.contentType && !file.contentType.startsWith('image/')) return interaction.reply(ephemeral('Le fichier doit être une image.'));
      if (kind === 'avatar') await client.user.setAvatar(file.url); else await client.user.setBanner(file.url);
    } else if (kind === 'status') {
      const s = globalcfg.get().status;
      s.presence = f.getStringSelectValues('presence')[0] || s.presence;
      s.type = f.getStringSelectValues('type')[0] || s.type;
      s.text = f.getTextInputValue('text').trim();
      s.custom = false;
      globalcfg.save(); applyStatus(client);
    }
  } catch (e) {
    return interaction.reply(ephemeral(`Modification impossible : ${e.message || 'erreur inconnue'}`));
  }
  return interaction.update(renderBotConfig(client));
}

// ---------- +serverlist ----------
function inviteUrl(client) {
  return `https://discord.com/oauth2/authorize?client_id=${client.user.id}&scope=bot+applications.commands&permissions=8`;
}

function renderServerList(client, query = '') {
  const all = [...client.guilds.cache.values()].sort((a, b) => b.memberCount - a.memberCount);
  const guilds = query ? all.filter((g) => g.name.toLowerCase().includes(query.toLowerCase())) : all;
  const shown = guilds.slice(0, 25);
  const head = new SectionBuilder()
    .addTextDisplayComponents(td(`## 📋 Liste des serveurs (${all.length})`))
    .setButtonAccessory(new ButtonBuilder().setCustomId(`ow_sl:search:${query}`.slice(0, 100)).setEmoji('🔍').setStyle(ButtonStyle.Secondary));
  const lines = shown.map((g) => `**${g.name}** (${g.memberCount}) · (\`${g.id}\`)`).join('\n') || 'Aucun serveur.';
  const c = new ContainerBuilder()
    .addSectionComponents(head)
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(lines + (guilds.length > 25 ? `\n-# ${guilds.length - 25} autre(s) serveur(s) non affiché(s), utilise la recherche.` : '')));
  if (shown.length) {
    const options = (id) => shown.map((g) => new StringSelectMenuOptionBuilder().setLabel(g.name.slice(0, 100)).setValue(g.id).setDescription(`${g.memberCount} membres`));
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('ow_sl:join').setPlaceholder('Rejoindre un serveur').addOptions(options())));
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('ow_sl:leave').setPlaceholder('Quitter un serveur').addOptions(options())));
  }
  c.addSeparatorComponents(sep());
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ow_sl:refresh:').setLabel('Rafraîchir la liste des serveurs').setStyle(ButtonStyle.Secondary)));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(`Inviter ${client.user.username}`).setURL(inviteUrl(client))));
  return { components: [c], flags: V2, allowedMentions: NOMENT };
}

async function createInvite(guild) {
  const me = guild.members.me;
  const channel = guild.channels.cache.find((ch) =>
    [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice].includes(ch.type)
    && ch.permissionsFor(me)?.has(PermissionFlagsBits.CreateInstantInvite));
  if (!channel) return null;
  const inv = await channel.createInvite({ maxAge: 3600, maxUses: 1, unique: true, reason: 'Invitation demandée par un owner' }).catch(() => null);
  return inv?.url || null;
}

async function onServerList(interaction) {
  const client = interaction.client;
  const [, action, extra] = interaction.customId.split(':');
  if (action === 'refresh') return interaction.update(renderServerList(client, extra || ''));
  if (action === 'search') {
    return interaction.showModal(new ModalBuilder().setCustomId('ow_slm:search').setTitle('Rechercher un serveur').addLabelComponents(
      new LabelBuilder().setLabel('Nom du serveur (vide pour tout afficher)').setTextInputComponent(shortInput('q', false, { max: 100 }))));
  }
  if (action === 'join') {
    const guild = client.guilds.cache.get(interaction.values[0]);
    if (!guild) return interaction.reply(ephemeral('Serveur introuvable.'));
    const url = await createInvite(guild);
    if (!url) return interaction.reply(ephemeral("Je ne peux pas créer d'invitation sur ce serveur."));
    const c = new ContainerBuilder().addTextDisplayComponents(td(`**${guild.name}**`)).addActionRowComponents(
      new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Aller sur le serveur').setURL(url)));
    return interaction.reply({ components: [c], flags: V2 | MessageFlags.Ephemeral });
  }
  if (action === 'leave') {
    const guild = client.guilds.cache.get(interaction.values[0]);
    if (!guild) return interaction.reply(ephemeral('Serveur introuvable.'));
    const c = new ContainerBuilder().addTextDisplayComponents(td(`Quitter le serveur **${guild.name}** ?`)).addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ow_gleave:${guild.id}`).setLabel('Confirmer').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('ow_gcancel').setLabel('Annuler').setStyle(ButtonStyle.Secondary)));
    return interaction.reply({ components: [c], flags: V2 | MessageFlags.Ephemeral });
  }
}

// ---------- Notification de nouveau serveur ----------
async function notifyNewGuild(guild) {
  const client = guild.client;
  const ownerId = owners.primary();
  if (!ownerId) return;
  const owner = await client.users.fetch(ownerId).catch(() => null);
  if (!owner) return;
  let inviter = null;
  try {
    const logs = await guild.fetchAuditLogs({ type: 28, limit: 1 });
    inviter = logs.entries.first()?.executor || null;
  } catch {}
  const members = guild.members.cache.size ? guild.members.cache : null;
  const bots = members ? members.filter((m) => m.user.bot).size : 0;
  const total = guild.memberCount;
  const users = client.guilds.cache.reduce((n, g) => n + g.memberCount, 0);
  const guildOwner = await guild.fetchOwner().catch(() => null);
  const icon = guild.iconURL({ extension: 'png', size: 128 });

  const head = new SectionBuilder()
    .addTextDisplayComponents(td('## Nouveau serveur'))
    .addTextDisplayComponents(td(`> \`${inviter?.username || 'Quelqu\'un'}\` vient de m'inviter sur un nouveau serveur`));
  if (icon) head.setThumbnailAccessory(new ThumbnailBuilder().setURL(icon));
  else head.setButtonAccessory(new ButtonBuilder().setCustomId('ow_noicon').setLabel("Pas d'icône").setStyle(ButtonStyle.Secondary).setDisabled(true));

  const c = new ContainerBuilder()
    .addSectionComponents(head)
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td([
      `• **Nom :** ${guild.name} (\`${guild.id}\`)`,
      `• **Propriétaire :** ${guildOwner ? `<@${guildOwner.id}> (\`${guildOwner.id}\`)` : `\`${guild.ownerId}\``}`,
      `• **Membres :** ${total} (\`${Math.max(total - bots, 0)}\` humains & \`${bots}\` bots)`,
    ].join('\n')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`-# Je possède maintenant ${client.guilds.cache.size} serveurs & ${users} utilisateurs !`));

  const buttons = [];
  const url = await createInvite(guild);
  if (url) buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Rejoindre le serveur').setURL(url));
  if (SUPPORT) buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Support').setURL(SUPPORT));
  buttons.push(new ButtonBuilder().setCustomId(`ow_gleave:${guild.id}`).setLabel('Quitter ce serveur').setStyle(ButtonStyle.Danger));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(...buttons));
  await owner.send({ components: [c], flags: V2, allowedMentions: NOMENT }).catch(() => {});
}

// ---------- Aiguillage ----------
const OWNER_COMMANDS = new Set([
  'blacklist', 'blacklistinfo', 'blacklistlove', 'blpic', 'blplainte', 'blreport', 'blsticker', 'cmd', 'cooldown',
  'default', 'editblacklist', 'leave', 'maincolor', 'mainhelpbanner', 'mainprefix', 'dm', 'permdesac', 'prefix', 'serverlist', 'settings',
  'unblacklist',
]);
const CONFIG_COMMANDS = new Set([
  'activity', 'botconfig', 'botname', 'clearactivity', 'color', 'compet', 'helpbanner', 'dnd', 'helptype', 'idle', 'invisible', 'listen',
  'online', 'playto', 'set', 'stream', 'watch',
]);
const handles = (cmd) => OWNER_COMMANDS.has(cmd) || CONFIG_COMMANDS.has(cmd);

async function run(message, cmd, args) {
  if (!isStaff(message.author.id)) return;
  if (SYSTEM_LISTS[cmd]) return cmdSystemList(message, cmd, args);
  switch (cmd) {
    case 'blacklist': return cmdBlacklist(message, args);
    case 'blacklistinfo': return cmdBlacklistInfo(message, args);
    case 'editblacklist': return cmdEditBlacklist(message, args);
    case 'unblacklist': return cmdUnblacklist(message, args);
    case 'cmd': return cmdCmd(message, args);
    case 'cooldown': return cmdCooldown(message, args);
    case 'default': return cmdDefault(message, args);
    case 'leave': return cmdLeave(message, args);
    case 'maincolor': return cmdColor(message, args, true);
    case 'color': return cmdColor(message, args, false);
    case 'botname': return cmdBotName(message, args);
    case 'mainhelpbanner': return cmdHelpBanner(message, args, true);
    case 'helpbanner': return cmdHelpBanner(message, args, false);
    case 'mainprefix': return cmdPrefix(message, args, true);
    case 'prefix': return cmdPrefix(message, args, false);
    case 'dm': return cmdDm(message, args);
    case 'permdesac': return cmdPermDesac(message, args);
    case 'serverlist': return message.channel.send(renderServerList(message.client));
    case 'settings': return cmdSettings(message);
    case 'helptype': return message.channel.send(renderHelpType());
    case 'botconfig': return message.channel.send(renderBotConfig(message.client));
    case 'set': return cmdSet(message, args);
    default: return cmdStatus(message, cmd, args);
  }
}

async function onInteraction(interaction) {
  const id = interaction.customId;
  if (!isStaff(interaction.user.id)) return interaction.reply(ephemeral("Tu n'as pas la permission d'utiliser ceci."));
  try {
    if (id.startsWith('ow_bl:')) return interaction.update(blacklistPage(Number(id.split(':')[1]) || 0));
    if (id.startsWith('ow_bcm:')) return await onBotConfigModal(interaction);
    if (id.startsWith('ow_bc:')) return await onBotConfig(interaction);
    if (id === 'ow_slm:search') return interaction.update(renderServerList(interaction.client, interaction.fields.getTextInputValue('q').trim()));
    if (id.startsWith('ow_sl:')) return await onServerList(interaction);
    if (id === 'ow_gcancel') return interaction.update({ components: [new ContainerBuilder().addTextDisplayComponents(td('Action annulée'))], flags: V2 });
    if (id.startsWith('ow_gleave:')) {
      const guild = interaction.client.guilds.cache.get(id.split(':')[1]);
      if (!guild) return interaction.reply(ephemeral('Je ne suis plus sur ce serveur.'));
      const name = guild.name;
      await guild.leave();
      return interaction.reply(ephemeral(`J'ai quitté le serveur **${name}**`));
    }
    if (id === 'ow_ht:type') {
      const gc = globalcfg.get();
      gc.helpType = gc.helpType === 'menu' ? 'bouton' : 'menu';
      globalcfg.save();
      return interaction.update(renderHelpType());
    }
    if (id === 'ow_ht:home') {
      const gc = globalcfg.get();
      gc.homePage = !gc.homePage;
      globalcfg.save();
      return interaction.update(renderHelpType());
    }
  } catch (e) {
    console.error('[owner]', e);
    const p = ephemeral(globalThis.__glowWhy?.(e) || 'Une erreur est survenue.');
    if (interaction.deferred || interaction.replied) interaction.followUp(p).catch(() => {}); else interaction.reply(p).catch(() => {});
  }
}

// Les messages d'aide sont écrits avec « + » : on met le vrai préfixe du serveur à la place.
function withPrefix(text, guildId) {
  if (typeof text !== 'string') return text;
  const p = guildPrefix(guildId);
  return p === '+' ? text : text.replace(/`\+(?=[a-z])/gi, () => '`' + p);
}

module.exports = {
  withPrefix, handles, run, onInteraction, start, enforceBlacklist, onGuildCreate, checkCooldown, logCommand,
  guildPrefix, globalPrefix, accentFor, helpBannerFor, botName, inviteUrl, SUPPORT, defaultsState, isSystemBlacklisted, OWNER_COMMANDS, CONFIG_COMMANDS,
};
