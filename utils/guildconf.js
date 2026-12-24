// Réglages par serveur ajoutés par le site, gardés dans data/panel-config.json de chaque copie de bot.
// Les bots les lisent avec client.panelConf(guildId) et font passer leurs commandes par
// client.commandGate(message ou interaction, nom de la commande).
const fs = require('fs');
const path = require('path');
const { MessageFlags, PermissionFlagsBits } = require('discord.js');

const cache = new Map(); // fichier -> contenu
const fileOf = dir => path.join(dir, 'data', 'panel-config.json');
// Jamais désactivables : gestion de l'abonnement.
const HIDDEN = new Set(['op', 'deop', 'mybot']);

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

// Pourquoi une commande est refusée ici (null = autorisée).
// Une commande coupée l'est pour tout le monde ; salons et rôles ne gênent pas les administrateurs.
function refusal(conf, sub, { guild, channel, channelId, member, userId }, name) {
  if (HIDDEN.has(name)) return null;
  if ((conf.cmdOff || []).includes(name)) return 'Cette commande est désactivée sur ce serveur.';
  const boss = String(userId) === String(sub.ownerId) || String(userId) === String(guild.ownerId)
    || Boolean(member?.permissions?.has?.(PermissionFlagsBits.Administrator));
  if (boss) return null;
  // Un salon ou un rôle supprimé ne doit pas bloquer tout le monde.
  const channels = (conf.cmdChannels || []).filter(id => guild.channels.cache.has(id));
  if (channels.length && !channels.includes(channelId) && !channels.includes(channel?.parentId)) {
    return `Utilise les commandes dans ${channels.slice(0, 5).map(id => `<#${id}>`).join(', ')}.`;
  }
  const roles = (conf.cmdRoles || []).filter(id => guild.roles.cache.has(id));
  if (roles.length && !roles.some(id => member?.roles?.cache?.has(id))) return 'Tu n’as pas le rôle demandé pour utiliser ce bot.';
  return null;
}

function attach(client, sub, dir) {
  client.panelConf = gid => get(dir, gid);
  client.commandGate = async (ctx, name) => {
    if (!ctx?.guild) return true;
    const why = refusal(get(dir, ctx.guild.id), sub, {
      guild: ctx.guild, channel: ctx.channel, channelId: ctx.channelId || ctx.channel?.id,
      member: ctx.member, userId: (ctx.user || ctx.author)?.id,
    }, String(name || '').toLowerCase());
    if (!why) return true;
    if (ctx.isRepliable) await ctx.reply({ content: why, flags: MessageFlags.Ephemeral }).catch(() => {});
    else {
      const m = await ctx.reply?.({ content: why, allowedMentions: { parse: [], repliedUser: false } }).catch(() => null);
      if (m?.delete) setTimeout(() => m.delete().catch(() => {}), 8000).unref?.();
    }
    return false;
  };
}

module.exports = { get, set, attach, refusal, HIDDEN };
