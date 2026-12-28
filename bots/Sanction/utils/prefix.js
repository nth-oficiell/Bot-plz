// Commandes préfixe (par défaut « - ») : chaque commande / marche aussi en message, ex. « -warn @membre spam ».
// Les arguments sont lus dans l'ordre des options de la commande /.
const { MessageFlags } = require('discord.js');
const botconfig = require('./botconfig');
const { error, note } = require('./ui');

const T = { STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6, CHANNEL: 7, ROLE: 8, NUMBER: 10 };
const ID = /^\d{17,20}$/;
const SKIP = new Set(['owner']); // déjà gérée à part par le manager

const prefix = () => String(botconfig.get().prefix || '-');

function pick(token, re) {
  if (!token) return null;
  const m = token.match(re);
  if (m) return m[1];
  return ID.test(token) ? token : null;
}

async function parse(message, options, tokens) {
  const values = {};
  const toks = [...tokens];
  // Le dernier texte prend toute la fin du message.
  const lastText = [...options].reverse().find(o => o.type === T.STRING && !o.choices?.length && !/^id$/i.test(o.name));
  for (const o of options) {
    const tok = toks[0];
    let v;
    if (o.type === T.USER) {
      const id = pick(tok, /^<@!?(\d+)>$/);
      if (id) { v = await message.client.users.fetch(id).catch(() => null); if (v) toks.shift(); else v = undefined; }
    } else if (o.type === T.ROLE) {
      const id = pick(tok, /^<@&(\d+)>$/);
      const r = id && message.guild.roles.cache.get(id);
      if (r) { v = r; toks.shift(); }
    } else if (o.type === T.CHANNEL) {
      const id = pick(tok, /^<#(\d+)>$/);
      const c = id && message.guild.channels.cache.get(id);
      if (c) { v = c; toks.shift(); }
    } else if (o.type === T.INTEGER || o.type === T.NUMBER) {
      if (tok !== undefined && /^-?\d+(?:[.,]\d+)?$/.test(tok)) { const n = Number(tok.replace(',', '.')); v = o.type === T.INTEGER ? Math.trunc(n) : n; toks.shift(); }
    } else if (o.type === T.BOOLEAN) {
      const t = tok?.toLowerCase();
      if (['oui', 'on', 'true', '1'].includes(t)) { v = true; toks.shift(); } else if (['non', 'off', 'false', '0'].includes(t)) { v = false; toks.shift(); }
    } else if (tok !== undefined) {
      if (o.choices?.length) {
        const c = o.choices.find(x => [x.value, x.name].some(y => String(y).toLowerCase() === tok.toLowerCase()));
        if (c) { v = c.value; toks.shift(); }
      } else if (/^id$/i.test(o.name)) {
        // Un ID seulement s'il ressemble à un ID et qu'aucun membre n'a déjà été donné.
        if (ID.test(tok) && !Object.values(values).some(x => x?.username)) { v = tok; toks.shift(); }
      } else if (o === lastText) { v = toks.join(' '); toks.length = 0; }
      else v = toks.shift();
    }
    if (v === undefined && o.required) return { missing: o };
    if (v !== undefined) values[o.name] = v;
  }
  return { values };
}

function fake(message, name, values, sub) {
  let first = null;
  const out = p => {
    const o = typeof p === 'string' ? note(p) : { ...p };
    if (o.flags !== undefined) o.flags = Number(o.flags) & ~MessageFlags.Ephemeral;
    delete o.ephemeral; delete o.fetchReply; delete o.withResponse;
    o.allowedMentions = o.allowedMentions || { parse: [] };
    return o;
  };
  const send = async p => { const m = await message.channel.send(out(p)); first = first || m; return m; };
  const get = n => (values[n] === undefined ? null : values[n]);
  const i = {
    id: message.id, commandName: name, viaPrefix: true, createdTimestamp: message.createdTimestamp,
    client: message.client, guild: message.guild, guildId: message.guild.id,
    channel: message.channel, channelId: message.channel.id,
    user: message.author, member: message.member, memberPermissions: message.member?.permissions,
    deferred: false, replied: false,
    isChatInputCommand: () => true, isRepliable: () => true, inGuild: () => true,
    isButton: () => false, isStringSelectMenu: () => false,
    options: {
      getSubcommand: () => sub,
      getString: n => (typeof values[n] === 'string' ? values[n] : null),
      getInteger: get, getNumber: get, getBoolean: get, getUser: get, getChannel: get, getRole: get,
      getMember: n => (values[n] ? message.guild.members.cache.get(values[n].id) || null : null),
      getAttachment: () => message.attachments?.first() || null,
    },
    async deferReply() { i.deferred = true; await message.channel.sendTyping().catch(() => {}); },
    async reply(p) { i.replied = true; return send(p); },
    async editReply(p) { i.replied = true; return first ? first.edit(out(p)).catch(() => send(p)) : send(p); },
    async followUp(p) { return send(p); },
    async deleteReply() { if (first) await first.delete().catch(() => {}); },
    async fetchReply() { return first; },
  };
  return i;
}

const usage = (name, opts) => `${prefix()}${name} ${opts.map(o => (o.required ? `<${o.name}>` : `[${o.name}]`)).join(' ')}`.trim();

async function onMessage(message, client) {
  if (!message.inGuild() || message.author.bot) return;
  const p = prefix();
  if (!message.content.startsWith(p)) return;
  const args = message.content.slice(p.length).trim().split(/\s+/).filter(Boolean);
  const name = (args.shift() || '').toLowerCase();
  if (!name || SKIP.has(name)) return;
  const command = client.commands?.get(name);
  if (!command?.execute || !command.data?.toJSON) return;
  if (client.commandGate && !(await client.commandGate(message, name))) return;
  let opts = command.data.toJSON().options || [];
  let sub = null;
  let tokens = args;
  if (opts.length && opts.every(o => o.type === 1)) {
    const s = opts.find(o => o.name === args[0]?.toLowerCase());
    if (!s) return message.channel.send(error(`Choisis une sous-commande : ${opts.map(o => `\`${p}${name} ${o.name}\``).join(', ')}`)).catch(() => {});
    sub = s.name; opts = s.options || []; tokens = args.slice(1);
  }
  const r = await parse(message, opts, tokens);
  if (r.missing) return message.channel.send(error(`Il manque **${r.missing.name}**.\n\`${sub ? usage(`${name} ${sub}`, opts) : usage(name, opts)}\``)).catch(() => {});
  const go = () => command.execute(fake(message, name, r.values, sub), client);
  return client.commandRun ? client.commandRun(message, name, go) : go();
}

module.exports = { onMessage, prefix, parse };
