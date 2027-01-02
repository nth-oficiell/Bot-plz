// Lance les commandes (slash et préfixe) et répond aux boutons, menus et formulaires.
// Une commande : def('clé', { cat, desc, level, alias, opts, hidden, defer, run }).
//   level : 'tous' | 'equipe' | 'gerant' | 'owner' (voir src/acces.js : rank(ctx) rend 0, 1, 2 ou 3)
//   opts  : [{ n: nom, t: type, d: description, req, ch: [[valeur, texte]], min, max }], lues dans l'ordre avec le préfixe
//           types : user, role, channel, int, choice, word, text (le reste du message), time (« 10m », « 2h », « 3j »), file
//   run(ctx) : ctx.args, ctx.guild, ctx.channel, ctx.member, ctx.user, ctx.client, ctx.say(fiche), ctx.prefix, ctx.i ou ctx.message
// Un bouton : on('clé', (i, args) => …), customId « clé:arg1:arg2 ».
const { ChannelType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const botconfig = require('./botconfig');
const noms = require('./noms');
const kit = require('./kit');

const LEVELS = { tous: 0, equipe: 1, gerant: 2, owner: 3 };
const WHO = ['', 'Cette commande est réservée à l’équipe.', 'Cette commande est réservée aux gérants du bot et aux administrateurs.', 'Cette commande est réservée aux owners du bot.'];
const C = {}, ON = new Map();
function def(key, c) { C[key] = { key, alias: [], opts: [], level: 'tous', ...c }; return C[key]; }
const on = (key, fn) => ON.set(key, fn);
noms.init(C);

// Une phrase à montrer à la personne (« Ce membre n’est pas sur le serveur. »), plutôt qu'une panne.
class Refus extends Error {}
const refus = (text, detail) => { throw Object.assign(new Refus(text), { detail }); };
const oops = e => {
  if (e instanceof Refus) return kit.note(e.message, e.detail);
  console.error(`[${require('../product.json').name || 'bot'}]`, e);
  return kit.note(globalThis.__glowWhy?.(e) || 'Une erreur est survenue. Réessaie dans un instant.');
};

const UNITS = { s: 1, m: 60, min: 60, h: 3600, j: 86400, d: 86400, sem: 604800, semaine: 604800, semaines: 604800, mois: 2592000 };
// « 1h30 », « 10m », « 3j » -> secondes, ou null.
function seconds(text) {
  const t = String(text || '').trim().toLowerCase();
  const x = /^(\d{1,3})h(\d{1,2})$/.exec(t);
  if (x) return Number(x[1]) * 3600 + Number(x[2]) * 60;
  const m = /^(\d{1,6})\s*(semaines?|sem|mois|min|[smhjd])$/.exec(t);
  return m ? Number(m[1]) * UNITS[m[2]] : null;
}
const ID = { user: /^<@!?(\d{17,20})>$|^(\d{17,20})$/, role: /^<@&(\d{17,20})>$|^(\d{17,20})$/, channel: /^<#(\d{17,20})>$|^(\d{17,20})$/ };
const idOf = (t, w) => { const m = ID[t].exec(w || ''); return m && (m[1] || m[2]); };
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.GuildVoice];

function data(c) {
  const b = new SlashCommandBuilder().setName(noms.nameOf(c.key)).setDescription(kit.cut(c.desc, 100));
  const base = o => x => { x.setName(o.n).setDescription(kit.cut(o.d, 100)).setRequired(Boolean(o.req)); return x; };
  for (const o of [...c.opts].sort((a, z) => Boolean(z.req) - Boolean(a.req))) {
    const set = base(o);
    if (o.t === 'user') b.addUserOption(set);
    else if (o.t === 'role') b.addRoleOption(set);
    else if (o.t === 'channel') b.addChannelOption(x => set(x).addChannelTypes(...(o.types || TEXT)));
    else if (o.t === 'int') b.addIntegerOption(x => { set(x); if (o.min != null) x.setMinValue(o.min); if (o.max != null) x.setMaxValue(o.max); return x; });
    else if (o.t === 'file') b.addAttachmentOption(set);
    else if (o.t === 'choice') b.addStringOption(x => set(x).addChoices(...o.ch.map(([value, name]) => ({ name, value }))));
    else b.addStringOption(x => set(x).setMaxLength(o.max || (o.t === 'text' ? 1000 : 100)));
  }
  return b;
}
function check(o, v) {
  if (o.t === 'time') { const s = seconds(v); return s ? s : refus(`Durée non comprise : \`${kit.clean(v, 30)}\`.`, 'Exemples : 10m, 2h, 3j.'); }
  if (o.t === 'int' && ((o.min != null && v < o.min) || (o.max != null && v > o.max))) refus(`**${o.n}** doit être entre ${o.min ?? 0} et ${o.max ?? 'l’infini'}.`);
  return v;
}
function fromSlash(c, i) {
  const a = {};
  for (const o of c.opts) {
    const g = i.options, v = o.t === 'user' ? g.getUser(o.n)?.id : o.t === 'role' ? g.getRole(o.n)?.id : o.t === 'channel' ? g.getChannel(o.n)?.id
      : o.t === 'int' ? g.getInteger(o.n) : o.t === 'file' ? g.getAttachment(o.n) : g.getString(o.n)?.trim();
    if (v != null && v !== '') a[o.n] = check(o, v);
  }
  return a;
}
const usage = c => `${botconfig.prefix()}${noms.nameOf(c.key)}${c.opts.map(o => (o.req ? ` <${o.n}>` : ` [${o.n}]`)).join('')}`;
function fromWords(c, rest, message) {
  const a = {}, files = [...(message.attachments?.values?.() || [])];
  for (const o of c.opts) {
    const word = /^\S+/.exec(rest)?.[0];
    const take = v => { rest = rest.slice(word.length).trimStart(); return v; };
    let v;
    if (o.t === 'file') v = files.shift();
    else if (!word) v = undefined;
    else if (ID[o.t]) v = idOf(o.t, word) ? take(idOf(o.t, word)) : undefined;
    else if (o.t === 'int') v = /^\d{1,9}$/.test(word) ? take(Number(word)) : undefined;
    else if (o.t === 'choice') { const w = noms.flat(word), hit = o.ch.find(([x, n]) => noms.flat(x) === w || noms.flat(n) === w); v = hit && take(hit[0]); }
    else if (o.t === 'time') v = seconds(word) ? take(word) : undefined;
    else if (o.t === 'word') v = take(word.slice(0, o.max || 100));
    else { v = rest.slice(0, o.max || 1000).trim(); rest = ''; }
    if (v != null && v !== '') a[o.n] = check(o, v);
    else if (o.req) refus(`Il manque **${o.n}** : ${o.d.charAt(0).toLowerCase()}${o.d.slice(1)}`, `Utilisation : \`${usage(c)}\``);
  }
  return a;
}

// Le droit d'utiliser la commande. Un accès donné depuis Gestion suffit, sauf pour ce qui règle le bot.
const acces = () => require('./acces');
function allowed(c, ctx) {
  const need = LEVELS[c.level] || 0;
  if (!need || acces().rank(ctx) >= need) return true;
  return need < 2 && ctx.client.commandGranted?.(ctx.i || ctx.message, c.key) === true;
}
async function go(c, ctx) {
  if (!allowed(c, ctx)) return ctx.say(kit.quiet(kit.note(WHO[LEVELS[c.level]])));
  return c.run(ctx);
}

function slash(key) {
  const c = C[key];
  return {
    key, data: data(c),
    async execute(i, client) {
      if (!i.guild) return i.reply(kit.quiet(kit.note('Cette commande marche seulement sur un serveur.')));
      const say = p => {
        if (i.deferred && !i.replied) return i.editReply({ ...p, flags: kit.V2 });
        return i.replied ? i.followUp(p) : i.reply(c.hidden ? kit.quiet(p) : p);
      };
      const ctx = { key, i, guild: i.guild, channel: i.channel, member: i.member, user: i.user, client, prefix: '/', say };
      try {
        ctx.args = fromSlash(c, i);
        if (c.defer && allowed(c, ctx)) await i.deferReply(c.hidden ? { flags: MessageFlags.Ephemeral } : {});
        return await go(c, ctx);
      } catch (e) { return say(kit.quiet(oops(e))).catch(() => {}); }
    },
  };
}

// Renvoie true si le message était une commande du bot.
async function prefix(message, client) {
  const p = botconfig.prefix(), text = message.content || '';
  if (!message.guild || message.author?.bot || !text.toLowerCase().startsWith(p.toLowerCase())) return false;
  const m = /^(\S+)\s*([\s\S]*)$/.exec(text.slice(p.length)), key = m && noms.keyOf(m[1]);
  if (!key) return false;
  const c = C[key];
  if (client.commandGate && !(await client.commandGate(message, key))) return true;
  const say = x => message.channel.send({ ...x, flags: kit.V2 });
  const ctx = { key, message, guild: message.guild, channel: message.channel, member: message.member, user: message.author, client, prefix: p, say };
  try {
    if (!ctx.member) ctx.member = await message.guild.members.fetch(message.author.id);
    if (allowed(c, ctx)) ctx.args = fromWords(c, m[2], message);
    await go(c, ctx);
  } catch (e) { await say(oops(e)).catch(() => {}); }
  return true;
}

async function interaction(i) {
  if (!i.guild || !i.customId) return false;
  const [key, ...args] = i.customId.split(':'), fn = ON.get(key);
  if (!fn) return false;
  try { await fn(i, args); } catch (e) {
    if (e?.code === 10062) return true;
    const p = kit.quiet(oops(e));
    await (i.deferred || i.replied ? i.followUp(p) : i.reply(p)).catch(() => {});
  }
  return true;
}
// Un panneau n'obéit qu'à la personne qui l'a ouvert.
const mine = (i, by) => { if (by && by !== i.user.id) refus('Ce panneau est à une autre personne.', 'Lance la commande pour ouvrir le tien.'); };

module.exports = { def, on, C, LEVELS, Refus, refus, slash, prefix, interaction, mine, usage, seconds, allowed };
