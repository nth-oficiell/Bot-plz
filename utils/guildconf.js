// Réglages par serveur ajoutés par le site, gardés dans data/panel-config.json de chaque copie de bot.
// Les bots les lisent avec client.panelConf(guildId) et font passer leurs commandes par
// client.commandGate(message ou interaction, nom de la commande).
const fs = require('fs');
const path = require('path');
const { MessageFlags, PermissionFlagsBits, ContainerBuilder, TextDisplayBuilder } = require('discord.js');

// Tout ce qu'on envoie ici est un container sans couleur.
const card = (content, flags = 0) => ({
  components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(content))],
  flags: MessageFlags.IsComponentsV2 | flags,
});

const cache = new Map(); // fichier -> contenu
const fileOf = dir => path.join(dir, 'data', 'panel-config.json');
// Jamais désactivables : gestion de l'abonnement.
const HIDDEN = new Set(['op', 'deop', 'mybot']);
// Les modules du bot Gestion, à couper d'un coup depuis le site (« Modules désactivés »).
const MODULES = {
  economie: { label: 'Économie et boutique', cmds: ['daily', 'solde', 'pay', 'riches', 'ecodonner', 'boutique'] },
  mariages: { label: 'Mariages', cmds: ['marier', 'divorcer', 'couple'] },
  rappels: { label: 'Rappels', cmds: ['rappel', 'rappels'] },
  programmes: { label: 'Messages programmés et compte à rebours', cmds: ['programmer', 'programmes', 'rebours'] },
  jeux: { label: 'Jeux (pendu, morpion, puissance 4)', cmds: ['pendu', 'morpion', 'puissance4'] },
  loupgarou: { label: 'Loup-garou', cmds: ['loupgarou'] },
  captcha: { label: 'Captcha', cmds: ['captcha'] },
  profil: { label: 'Carte de profil', cmds: ['profil'] },
  annonces: { label: 'Annonces Twitch et YouTube', cmds: ['annonces'] },
  invitations: { label: 'Récompenses d’invitations', cmds: ['recompenses'] },
};
const moduleOf = name => Object.entries(MODULES).find(([, m]) => m.cmds.includes(name));

function load(dir) {
  const file = fileOf(dir);
  if (cache.has(file)) return cache.get(file);
  let d = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) d = parsed;
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('[panel-config] fichier illisible :', e.message);
  }
  cache.set(file, d);
  return d;
}

const get = (dir, gid) => load(dir)[String(gid)] || {};

function set(dir, gid, patch) {
  const all = load(dir);
  all[String(gid)] = { ...(all[String(gid)] || {}), ...patch };
  const file = fileOf(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(all));
  fs.renameSync(`${file}.tmp`, file);
}

const waits = new Map(); // « bot:serveur:membre:commande » -> prochaine utilisation

// Pourquoi une commande est refusée ici (null = autorisée).
// Une commande coupée l'est pour tout le monde ; le reste ne gêne pas les administrateurs.
function refusal(conf, sub, { guild, channel, channelId, member, userId }, name) {
  if (HIDDEN.has(name)) return null;
  if ((conf.cmdOff || []).includes(name)) return 'Cette commande est désactivée sur ce serveur.';
  const mod = /^Gestion/.test(sub?.product || '') && moduleOf(name);
  if (mod && (conf.cmdModsOff || []).includes(mod[0])) return `Le module ${mod[1].label} est désactivé sur ce serveur.`;
  const boss = String(userId) === String(sub.ownerId) || String(userId) === String(guild.ownerId) || Boolean(sub?.__dir && require('./botowners').list(sub.__dir).includes(String(userId)))
    || Boolean(member?.permissions?.has?.(PermissionFlagsBits.Administrator));
  if (boss) return null;
  const has = id => member?.roles?.cache?.has(id);
  if ((conf.cmdBlockUsers || []).includes(String(userId)) || (conf.cmdBlockRoles || []).some(has)) return 'Tu n’as pas le droit d’utiliser ce bot.';
  // La règle de la commande passe avant les réglages généraux.
  // Un salon ou un rôle supprimé ne doit pas bloquer tout le monde.
  const rule = (conf.cmdRules || []).find(r => r.cmd === name) || {};
  const alive = (own, all, cache) => {
    const mine = (own || []).filter(id => cache.has(id));
    return mine.length ? mine : (all || []).filter(id => cache.has(id));
  };
  const channels = alive(rule.channels, conf.cmdChannels, guild.channels.cache);
  if (channels.length && !channels.includes(channelId) && !channels.includes(channel?.parentId)) {
    return `Utilise ${rule.channels?.length ? 'cette commande' : 'les commandes'} dans ${channels.slice(0, 5).map(id => `<#${id}>`).join(', ')}.`;
  }
  const roles = alive(rule.roles, conf.cmdRoles, guild.roles.cache);
  if (roles.length && !roles.some(has)) return `Tu n’as pas le rôle demandé pour ${rule.roles?.length ? 'cette commande' : 'utiliser ce bot'}.`;
  const wait = Number(rule.wait) || Number(conf.cmdWait) || 0;
  if (wait) {
    const key = `${sub.id}:${guild.id}:${userId}:${name}`;
    const until = waits.get(key) || 0;
    if (until > Date.now()) return `Attends encore ${Math.ceil((until - Date.now()) / 1000)} s avant de refaire cette commande.`;
    if (waits.size > 5000) for (const [k, t] of waits) if (t < Date.now()) waits.delete(k);
    waits.set(key, Date.now() + wait * 1000);
  }
  return null;
}

// Note chaque commande utilisée dans le salon choisi.
function logUse(conf, ctx, name, why) {
  const ch = ctx.guild.channels.cache.get(conf.cmdLog);
  if (!ch?.send) return;
  const user = ctx.user || ctx.author;
  Promise.resolve(ch.send({
    ...card(`<@${user.id}> a utilisé \`${name}\` dans <#${ctx.channelId || ctx.channel?.id}>${why ? ' (refusée)' : ''}`), allowedMentions: { parse: [] },
  })).catch(() => {});
}

// Commandes personnalisées : le premier mot du message, s'il en est une, reçoit le texte choisi sur le site.
function customReply(conf, message) {
  const list = conf.cmdCustom;
  if (!list?.length || !message.content) return null;
  const word = message.content.trim().split(/\s+/)[0].toLowerCase();
  const c = list.find(x => x.name === word);
  if (!c) return null;
  const g = message.guild, u = message.author;
  const text = c.reply.replace(/\{user\}/gi, `<@${u.id}>`).replace(/\{user\.name\}/gi, () => message.member?.displayName || u.username)
    .replace(/\{server\}/gi, () => g.name).replace(/\{members\}/gi, String(g.memberCount));
  return { c, text: text.slice(0, 2000) };
}

function attach(client, sub, dir) {
  Object.defineProperty(sub, '__dir', { value: dir, enumerable: false, configurable: true, writable: true });
  client.panelConf = gid => get(dir, gid);
  if (!client.__glowCustom) {
    client.__glowCustom = true;
    client.on('messageCreate', async message => {
      if (!message.guild || message.author?.bot) return;
      const conf = get(dir, message.guild.id);
      const hit = customReply(conf, message);
      if (!hit) return;
      if ((conf.cmdBlockUsers || []).includes(message.author.id)) return;
      if (hit.text.trim()) await message.channel.send({ ...card(hit.text), allowedMentions: { parse: [], users: [message.author.id] } }).catch(() => {});
      if (hit.c.del) message.delete().catch(() => {});
    });
  }
  require('./botlook').attach(client, sub, gid => get(dir, gid).look);
  // Permissions réglées depuis Gestion (utils/permbots.js). commandGranted : la personne a cette commande par ce réglage,
  // le bot peut passer ses propres contrôles. commandRun : lance la commande en le faisant savoir au reste du code du bot.
  const permbots = require('./permbots');
  permbots.attach(client, sub, dir);
  const verdict = (ctx, name) => permbots.check(sub, dir, { guild: ctx?.guild, member: ctx?.member, userId: (ctx?.user || ctx?.author)?.id }, name);
  client.commandGranted = (ctx, name) => verdict(ctx, String(name || '').toLowerCase())?.ok === true;
  client.botOwner = id => require('./botowners').isOwner(sub, dir, id);
  client.commandRun = (ctx, name, fn) => (client.commandGranted(ctx, name) ? permbots.run(String(name).toLowerCase(), fn) : fn());
  client.commandGate = async (ctx, rawName) => {
    if (!ctx?.guild) return true;
    const name = String(rawName || '').toLowerCase();
    const conf = get(dir, ctx.guild.id);
    let why = refusal(conf, sub, {
      guild: ctx.guild, channel: ctx.channel, channelId: ctx.channelId || ctx.channel?.id,
      member: ctx.member, userId: (ctx.user || ctx.author)?.id,
    }, name);
    const perm = why || !conf.permBots ? null : verdict(ctx, name);
    if (perm && !perm.ok) why = permbots.refusal(perm);
    if (conf.cmdLog) logUse(conf, ctx, name, why);
    // Après un court délai : le bot doit encore pouvoir répondre au message.
    if (conf.cmdClean && !ctx.isRepliable && ctx.delete) setTimeout(() => Promise.resolve(ctx.delete()).catch(() => {}), 6000).unref?.();
    if (!why) return true;
    const content = conf.cmdMsg ? `${conf.cmdMsg}\n-# ${why}` : why;
    // Une commande / sans réponse affiche une erreur chez Discord : on y répond toujours.
    if (ctx.isRepliable) await ctx.reply({ ...card(content, MessageFlags.Ephemeral), allowedMentions: { parse: [] } }).catch(() => {});
    else if (!conf.cmdQuiet) {
      const m = await ctx.reply?.({ ...card(content), allowedMentions: { parse: [], repliedUser: false } }).catch(() => null);
      if (m?.delete) setTimeout(() => m.delete().catch(() => {}), 8000).unref?.();
    }
    return false;
  };
  // +botconfig (Profile Builder + whitelist) sur tous les bots.
  try { require('./botprofile').attach(client, sub, dir); } catch (e) { console.warn('[botconfig]', e.message); }
}

module.exports = { get, set, attach, refusal, customReply, HIDDEN, MODULES, moduleOf };
