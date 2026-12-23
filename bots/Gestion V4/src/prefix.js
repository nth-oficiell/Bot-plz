const fs = require('fs');
const path = require('path');
const settings = require('./settings');
const aliases = require('./aliases');
const { makeContext, friendlyError, hasPerm, hasModAccess } = require('./core');
const salonsroles = require('./salonsroles');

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
  const active = guildPrefix || settings.defaultPrefix();
  if (active && content.startsWith(active)) return active;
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
  const name = aliases.resolve(parts[0].toLowerCase());
  const cmd = get(name);
  if (!cmd) return true;

  const ctx = makeContext(message, { prefix: guildPrefix || settings.defaultPrefix(), matchedPrefix: prefix, raw, args: parts.slice(1), commandName: name });
  const permissions = require('./permissions');
  const verdict = permissions.check({ guild: message.guild, member: message.member, user: message.author, channel: message.channel }, name);
  if (!verdict.ok) {
    await permissions.deny(message, name, verdict).catch(() => {});
    return true;
  }
  try {
    if (!verdict.bypass && cmd.perms?.length) {
      const allowed = cmd.mod ? hasModAccess(message.member, message.author, message.guildId, cmd.perms) : hasPerm(message.member, message.author, cmd.perms);
      if (!allowed) {
        await ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
        return true;
      }
    }
    if (await salonsroles.wrongModChannel(message, name, cmd.category)) return true;
    if (typeof message.client?.supportNotice === 'function') await message.client.supportNotice(message.author, message.channel);
    if (verdict.bypass) await permissions.run(() => cmd.execute(ctx));
    else await cmd.execute(ctx);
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
