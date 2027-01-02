// Mots interdits, à paliers sur 24 h : message effacé, puis exclu 10 min, 1 h et 1 jour.
const db = require('./db');
const { sendLog } = require('./punish');
const { note } = require('./kit');

const MAX = 200;
const TIERS = [[0, 'message effacé'], [10 * 60_000, 'exclu 10 min'], [3600_000, 'exclu 1 h'], [86400_000, 'exclu 1 jour']];
const brut = (send) => (globalThis.__glowBrut ? globalThis.__glowBrut(send) : send());

const words = (guildId) => (db.guild(guildId).words ||= []);
const clean = (text) => String(text || '').split(/[,\n]/).map((x) => x.trim().toLowerCase().slice(0, 60)).filter(Boolean);
function add(guildId, text) { const g = db.guild(guildId); g.words = [...new Set([...words(guildId), ...clean(text)])].slice(0, MAX); db.save(); return g.words; }
function remove(guildId, text) { const g = db.guild(guildId), out = new Set(clean(text)); g.words = words(guildId).filter((w) => !out.has(w)); db.save(); return g.words; }
function empty(guildId) { db.guild(guildId).words = []; db.save(); }

// Sans accents, et les chiffres mis à la place des lettres sont relus : « s4lut » se lit « salut ».
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o').replace(/[$5]/g, 's').replace(/7/g, 't');
// Chaque mot n'est préparé qu'une fois, pas à chaque message.
const ready = new Map();
function test(word) {
  let t = ready.get(word);
  if (!t) {
    const x = norm(word).trim();
    const re = x && !x.includes(' ') && new RegExp(`(^|[^a-z0-9])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`);
    t = !x ? () => false : !re ? (n) => n.includes(x) : (n, squeezed) => (n.includes(x) && re.test(n)) || (x.length >= 5 && squeezed.includes(x));
    if (ready.size > 5000) ready.clear();
    ready.set(word, t);
  }
  return t;
}
function find(content, list) {
  const n = norm(content), squeezed = n.replace(/[^a-z0-9]/g, '');
  return list.find((w) => test(w)(n, squeezed));
}

const strikes = new Map();
// Renvoie true si le message a été effacé.
async function onMessage(message) {
  const list = db.guild(message.guild.id).words;
  if (!list?.length || !message.content || !find(message.content, list)) return false;
  const k = `${message.guild.id}:${message.author.id}`, now = Date.now();
  const past = (strikes.get(k) || []).filter((t) => now - t < 86400_000);
  past.push(now);
  if (strikes.size > 5000) strikes.clear();
  strikes.set(k, past);
  const level = Math.min(past.length, TIERS.length) - 1, [ms, done] = TIERS[level];
  await message.delete().catch(() => {});
  if (ms) await message.member?.timeout(ms, `Mot interdit (${past.length} en 24 h)`).catch(() => {});
  const snippet = message.content.replace(/\s+/g, ' ').trim().slice(0, 400);
  await brut(() => sendLog(message.guild, { title: 'Mot interdit', lines: [`**Membre :** <@${message.author.id}> (\`${message.author.id}\`)`, `**Salon :** <#${message.channelId}>`, `**Sanction :** ${done} (${past.length} en 24 h)`, `**Message :** ${snippet}`] }));
  const warn = await message.channel.send({
    ...note(`<@${message.author.id}>, ce mot est interdit ici. ${level ? `Tu es ${done}.` : 'La prochaine fois, ce sera une exclusion.'}`),
    allowedMentions: { users: [message.author.id] },
  }).catch(() => null);
  if (warn) setTimeout(() => warn.delete().catch(() => {}), 8000).unref?.();
  return true;
}

module.exports = { MAX, TIERS, words, add, remove, empty, find, onMessage };
