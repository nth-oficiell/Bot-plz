const { MessageFlags, PermissionsBitField } = require('discord.js');
const { build, payload, COLORS, isBotOwner, isBotBuyer } = require('./slash-core');
const permctx = require('./permctx');

// Chargés à la demande : slash/ dépend de container.js (évite la dépendance circulaire)
const slashMod = () => require('./slash');

// Commandes gérées à part dans container.js (panneaux dédiés)
const HANDLED_ELSEWHERE = new Set(['help', 'container', 'soutien', 'ghostping', 'compteur', 'honeypot', 'joinsettings', 'variables']);

const T = { SUB: 1, STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6, CHANNEL: 7, ROLE: 8, NUMBER: 10 };
const ID = /^\d{17,20}$/;
const BOOL_TRUE = ['oui', 'true', 'on', 'yes', '1', 'o', 'y'];
const BOOL_FALSE = ['non', 'false', 'off', 'no', '0', 'n'];

const compiled = new Map();
function compile(name) {
  if (!compiled.has(name)) {
    const def = slashMod().defs[name];
    const json = build(def).data.toJSON();
    compiled.set(name, { def, options: json.options || [] });
  }
  return compiled.get(name);
}

function usage(prefix, name, options) {
  const parts = options.map((o) => (o.required ? `<${o.name}>` : `[${o.name}]`));
  return `${prefix}${name} ${parts.join(' ')}`.trim();
}

function mention(token, kind) {
  if (!token) return null;
  const re = { user: /^<@!?(\d+)>$/, channel: /^<#(\d+)>$/, role: /^<@&(\d+)>$/ }[kind];
  const m = token.match(re);
  if (m) return m[1];
  return ID.test(token) ? token : null;
}

// Convertit les arguments texte en valeurs d'options, dans l'ordre déclaré
async function parseArgs(message, options, tokens, greedy) {
  const values = {};
  const toks = [...tokens];
  for (let idx = 0; idx < options.length; idx++) {
    const o = options[idx];
    const isLast = idx === options.length - 1;
    const tok = toks[0];
    let value;
    switch (o.type) {
      case T.USER: {
        const id = mention(tok, 'user');
        if (id) { value = await message.client.users.fetch(id).catch(() => null); if (value) toks.shift(); }
        break;
      }
      case T.CHANNEL: {
        const id = mention(tok, 'channel');
        const ch = id && message.guild.channels.cache.get(id);
        if (ch) { value = ch; toks.shift(); }
        break;
      }
      case T.ROLE: {
        const id = mention(tok, 'role');
        const r = id && message.guild.roles.cache.get(id);
        if (r) { value = r; toks.shift(); }
        break;
      }
      case T.INTEGER: case T.NUMBER: {
        if (tok !== undefined && /^-?\d+(?:[.,]\d+)?$/.test(tok)) {
          const n = Number(tok.replace(',', '.'));
          value = o.type === T.INTEGER ? Math.trunc(n) : n;
          if (value < o.min_value) return { small: o.name, min: o.min_value };
          toks.shift();
        }
        break;
      }
      case T.BOOLEAN: {
        const t = tok?.toLowerCase();
        if (BOOL_TRUE.includes(t)) { value = true; toks.shift(); }
        else if (BOOL_FALSE.includes(t)) { value = false; toks.shift(); }
        break;
      }
      default: {
        if (tok === undefined) break;
        if (o.choices?.length) {
          const c = o.choices.find((x) => String(x.value).toLowerCase() === tok.toLowerCase() || String(x.name).toLowerCase() === tok.toLowerCase());
          if (c) { value = c.value; toks.shift(); }
        } else if (isLast || o.name === greedy) {
          value = toks.join(' '); toks.length = 0;
        } else {
          value = toks.shift();
        }
      }
    }
    if (value === undefined && o.required) return { missing: o.name };
    if (o.max_length && value) value = value.slice(0, o.max_length); // limites que Discord n'applique qu'aux commandes slash
    if (value !== undefined) values[o.name] = value;
  }
  return { values };
}

function stripColor(payload) {
  if (payload?.components) {
    for (const c of payload.components) if (c?.data && 'accent_color' in c.data) delete c.data.accent_color;
  }
  return payload;
}

// Owners et buyers du bot : tout. Accès donné par +change / +setperm : la permission que demande la commande.
function permissionsOf(message) {
  if (isBotOwner(message.author) || isBotBuyer(message.author) || permctx.isBypass()) return new PermissionsBitField(PermissionsBitField.All);
  return message.member?.permissions;
}

function makeInteraction(message, name, values, subcommand, needed) {
  let first = null;
  const toSend = (p) => {
    const out = typeof p === 'string' ? require('./kit').note(p) : { ...p };
    if (out.flags !== undefined) out.flags &= ~MessageFlags.Ephemeral;
    delete out.ephemeral; delete out.fetchReply;
    out.allowedMentions = out.allowedMentions || { parse: [] };
    return stripColor(out);
  };
  const send = async (p) => {
    const sent = await message.channel.send(toSend(p));
    first = first || sent;
    return sent;
  };
  const get = (n) => (values[n] === undefined ? null : values[n]);
  const i = {
    id: message.id,
    commandName: name,
    viaPrefix: true,
    createdTimestamp: message.createdTimestamp,
    client: message.client,
    guild: message.guild,
    guildId: message.guild.id,
    channel: message.channel,
    channelId: message.channel.id,
    user: message.author,
    member: message.member,
    memberPermissions: permissionsOf(message, needed),
    locale: message.guild.preferredLocale,
    deferred: false,
    replied: false,
    isChatInputCommand: () => true,
    isRepliable: () => true,
    inGuild: () => true,
    options: {
      getSubcommand: () => subcommand,
      getString: (n) => (typeof values[n] === 'string' ? values[n] : null),
      getInteger: get, getNumber: get, getBoolean: get,
      getUser: get, getChannel: get, getRole: get,
      getMember: (n) => (values[n] ? message.guild.members.cache.get(values[n].id) || null : null),
      getAttachment: () => message.attachments?.first() || null,
    },
    async deferReply() { i.deferred = true; await message.channel.sendTyping().catch(() => {}); },
    async reply(p) { i.replied = true; return send(p); },
    async editReply(p) {
      i.replied = true;
      if (first) return first.edit(toSend(p)).catch(() => send(p));
      return send(p);
    },
    async followUp(p) { return send(p); },
    async deleteReply() { if (first) await first.delete().catch(() => {}); },
    async fetchReply() { return first; },
  };
  return i;
}

// Ce qui ne va pas, la commande telle qu'il faut l'écrire, puis les choix possibles.
function sendUsage(message, text, lines, opts = []) {
  const choix = opts.filter((o) => o.choices?.length).map((o) => `-# ${o.name} : ${o.choices.map((c) => `\`${c.value}\``).join(', ')}`);
  const body = [text, ...lines.map((l) => `\`${l}\``), ...choix, '-# Entre `< >` : obligatoire. Entre `[ ]` : facultatif.'].join('\n');
  return message.channel.send({ ...payload({ title: 'Erreur', body, color: COLORS.red }), allowedMentions: { parse: [] } }).catch(() => {});
}

async function run(message, name, args, prefix) {
  const { def, options } = compile(name);
  let opts = options;
  let subcommand = null;
  let tokens = args;
  if (options.length && options.every((o) => o.type === T.SUB)) {
    const sub = options.find((o) => o.name === args[0]?.toLowerCase());
    if (!sub) {
      const lines = options.map((o) => `${prefix}${name} ${o.name} ${usage('', '', o.options || [])}`.trim());
      return sendUsage(message, 'Dis ce que tu veux faire :', lines);
    }
    subcommand = sub.name;
    opts = sub.options || [];
    tokens = args.slice(1);
  }
  const parsed = await parseArgs(message, opts, tokens, def.greedy);
  if (parsed.small) return sendUsage(message, `**${parsed.small}** est trop petit : le minimum est ${parsed.min}.`, [`${prefix}${name} ${subcommand ? `${subcommand} ` : ''}${usage('', '', opts)}`.trim()]);
  if (parsed.missing) {
    const head = subcommand ? `${prefix}${name} ${subcommand}` : `${prefix}${name}`;
    const dit = opts.find((o) => o.name === parsed.missing)?.description?.replace(/\.$/, '');
    return sendUsage(message, `Il manque **${parsed.missing}**${dit ? ` : ${dit[0].toLowerCase()}${dit.slice(1)}.` : '.'}`, [`${head} ${usage('', '', opts)}`.trim()], opts);
  }
  const i = makeInteraction(message, name, parsed.values, subcommand, def.perms);
  const command = slashMod().make(name);
  return command.execute(i, message.client, subcommand);
}

function handles(name) {
  return !!slashMod().defs[name] && !HANDLED_ELSEWHERE.has(name);
}

function describe(name) {
  const { options } = compile(name);
  if (options.length && options.every((o) => o.type === T.SUB)) {
    return `${name} <${options.map((o) => o.name).join('/')}>`;
  }
  return usage('', name, options);
}

module.exports = { run, handles, describe, HANDLED_ELSEWHERE };
