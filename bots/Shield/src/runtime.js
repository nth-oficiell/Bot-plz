const { hasAccess, rank } = require('./utils/perms');
const { errorPayload, ephemeral } = require('./utils/ui');
const { toSlash, fromSlash, fromPrefix } = require('./utils/command');
const botconfig = require('./utils/botconfig');

const list = () => require('./commands');
let prefixMap = null;
let handlerMap = null;
const prefixCommands = () => {
  if (!prefixMap) {
    prefixMap = new Map();
    for (const c of list()) if (c.prefix !== false) for (const n of [c.name, ...(c.aliases || [])]) if (!prefixMap.has(n)) prefixMap.set(n, c);
  }
  return prefixMap;
};
const handlerCommands = () => {
  if (!handlerMap) {
    handlerMap = new Map();
    for (const c of list()) if (c.handler && !handlerMap.has(c.handler.ns)) handlerMap.set(c.handler.ns, c);
  }
  return handlerMap;
};
const usage = (cmd) => `${botconfig.prefix()}${cmd.name} ${(cmd.args || []).map((a) => (a.required ? `<${a.name}>` : `[${a.name}]`)).join(' ')}`.trim();

async function runCommand(cmd, ctx) {
  ctx.rank = rank(ctx.member);
  // Un accès donné depuis Gestion vaut les droits du bot pour cette commande.
  if (!hasAccess(cmd.access, ctx.member) && !ctx.client.commandGranted?.(ctx, cmd.name)) return ctx.reply(errorPayload("Tu n'as pas la permission d'utiliser cette commande."));
  const missing = (cmd.args || []).find((a) => a.required && !ctx.args[a.name]);
  if (missing) return ctx.reply(errorPayload(`Argument manquant : **${missing.name}**\nUsage : \`${usage(cmd)}\``));
  try { await cmd.run(ctx); } catch (err) {
    console.error(err);
    ctx.reply(errorPayload(globalThis.__glowWhy?.(err) || 'Une erreur est survenue.')).catch(() => {});
  }
}

function slash(cmd) {
  return {
    data: toSlash(cmd),
    async execute(i, client) {
      if (!i.guild) return;
      return runCommand(cmd, {
        client, guild: i.guild, member: i.member, user: i.user, channel: i.channel, args: fromSlash(cmd, i),
        reply: (p) => (i.replied || i.deferred ? i.followUp(p) : i.reply(p)),
        wait: () => i.deferReply(), // une action longue : Discord n’attend que 3 secondes
      });
    },
  };
}

async function onPrefixMessage(message, client) {
  const PREFIX = botconfig.prefix();
  if (!message.content.startsWith(PREFIX)) return false;
  const tokens = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const name = (tokens.shift() || '').toLowerCase();
  const cmd = prefixCommands().get(name);
  if (!cmd) return false;
  const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return true;
  // Commande refusée ici : le message passe quand même dans la protection.
  if (typeof client.commandGate === 'function' && !(await client.commandGate(message, cmd.name))) return false;
  const args = await fromPrefix(cmd, tokens, client, message.guild);
  if (typeof client.supportNotice === 'function') await client.supportNotice(message.author, message.channel);
  await runCommand(cmd, {
    client, guild: message.guild, member, user: message.author, channel: message.channel, args,
    reply: (p) => message.reply(p),
  });
  return true;
}

async function onComponent(i) {
  if (!i.guild) return;
  const [ns, ...parts] = i.customId.split(':');
  const cmd = handlerCommands().get(ns);
  if (!cmd) return;
  if (!cmd.handler.public && !hasAccess(cmd.access, i.member) && !i.client.commandGranted?.(i, cmd.name)) return i.reply(ephemeral(errorPayload("Tu n'as plus la permission d'utiliser ce panneau.")));
  return cmd.handler.handle(i, parts);
}

module.exports = { slash, onPrefixMessage, onComponent };
