const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits } = require('discord.js');
const settings = require('./settings');
const { makeContext, friendlyError, hasPerm, hasModAccess, COLORS } = require('./core');

let cache = null;

function load() {
  if (cache) return cache;
  const map = new Map();
  const dir = path.join(__dirname, 'cmds');
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort()) {
    const mod = require(path.join(dir, file));
    const list = Array.isArray(mod) ? mod : Object.values(mod);
    for (const cmd of list) {
      if (!cmd || typeof cmd.name !== 'string' || typeof cmd.execute !== 'function') {
        throw new Error(`Commande invalide dans ${file}`);
      }
      const name = cmd.name.toLowerCase();
      if (map.has(name)) throw new Error(`Commande en double : ${name}`);
      map.set(name, { ...cmd, name });
    }
  }
  cache = map;
  return cache;
}

function list() {
  return [...load().values()];
}

function names() {
  return [...load().keys()];
}

function get(name) {
  return load().get(String(name || '').toLowerCase());
}

function tokenize(input) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(input))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

function findPrefix(content, guildPrefix, client) {
  const botId = client?.user?.id;
  if (botId) {
    for (const mention of [`<@${botId}>`, `<@!${botId}>`]) {
      if (content === mention || content.startsWith(mention + ' ') || content.startsWith(mention + '\n')) return mention;
    }
  }
  const candidates = [...new Set([guildPrefix, settings.defaultPrefix()].filter(Boolean))];
  for (const p of candidates) if (content.startsWith(p)) return p;
  return null;
}

async function dispatch(message) {
  if (!message.guild || message.author?.bot || !message.content) return false;
  const guildId = message.guildId || message.guild?.id;
  const guildPrefix = settings.getPrefix(guildId);
  const prefix = findPrefix(message.content, guildPrefix, message.client);
  if (!prefix) return false;
  const raw = message.content.slice(prefix.length).trim();
  if (!raw) return false;
  const parts = tokenize(raw);
  if (!parts.length) return false;
  const name = parts[0].toLowerCase();
  const cmd = get(name);
  if (!cmd) return true;

  const ctx = makeContext(message, { prefix: guildPrefix || settings.defaultPrefix(), matchedPrefix: prefix, raw, args: parts.slice(1), commandName: name });
  try {
    if (cmd.ownerOnly && !settings.isOwner(message.author)) {
      await ctx.fail("Cette commande est réservée au propriétaire du bot.");
      return true;
    }
    if (cmd.rootOnly && !settings.isRootOwner(message.author)) {
      await ctx.fail("Cette commande est réservée au propriétaire principal du bot.");
      return true;
    }
    if (cmd.buyerOnly && !settings.isOwner(message.author) && !settings.isBuyer(message.author)) {
      await ctx.fail("Cette commande est réservée aux owners et aux buyers du bot.");
      return true;
    }
    const maint = settings.maintenance();
    const exempt = settings.isOwner(message.author) || settings.isBuyer(message.author) || message.member?.permissions?.has(PermissionFlagsBits.Administrator);
    if (maint.enabled && !exempt && !cmd.allowMaintenance) {
      const { payload } = require('./core');
      await message.channel.send({ ...payload({ title: 'Maintenance en cours', body: maint.message, color: COLORS.red }), allowedMentions: { parse: [] } }).catch(() => {});
      return true;
    }
    if (cmd.perms?.length) {
      const allowed = cmd.mod ? hasModAccess(message.member, message.author, message.guildId, cmd.perms) : hasPerm(message.member, message.author, cmd.perms);
      if (!allowed) {
        await ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
        return true;
      }
    }
    await cmd.execute(ctx);
  } catch (e) {
    if (e?.name === 'UserError' || e?.constructor?.name === 'UserError') {
      await ctx.fail(e.message).catch(() => {});
    } else {
      console.error(`[commande +${name}]`, e);
      await ctx.fail(friendlyError(e)).catch(() => {});
    }
  }
  return true;
}

module.exports = { load, list, names, get, dispatch, tokenize, findPrefix };
