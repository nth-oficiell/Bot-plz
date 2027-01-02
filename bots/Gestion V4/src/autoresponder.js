const store = require('./store');
const { payload, COLORS } = require('./core');
const { brut } = require('./ui');

const KEY = 'autoresponder';
const MAX = 50;
const cooldown = new Map();

function triggers(guildId) {
  const raw = store.peek(guildId, KEY);
  return Array.isArray(raw?.triggers) ? raw.triggers : [];
}

function save(guildId, list) {
  store.set(guildId, KEY, { triggers: list });
}

function add(guildId, trigger, response) {
  const t = String(trigger || '').trim();
  const r = String(response || '').trim();
  if (t.length < 1 || t.length > 100) throw new Error('Le déclencheur doit faire entre 1 et 100 caractères.');
  if (!r || r.length > 2000) throw new Error('La réponse doit faire entre 1 et 2000 caractères.');
  const list = triggers(guildId);
  if (list.length >= MAX) throw new Error(`Limite de ${MAX} réponses automatiques atteinte.`);
  if (list.some(x => x.trigger.toLowerCase() === t.toLowerCase())) throw new Error('Ce déclencheur existe déjà.');
  const item = { trigger: t, response: r, createdAt: Date.now() };
  list.push(item);
  save(guildId, list);
  return item;
}

function remove(guildId, trigger) {
  const list = triggers(guildId);
  const q = String(trigger || '').trim().toLowerCase();
  const idx = list.findIndex(x => x.trigger.toLowerCase() === q);
  if (idx === -1) return null;
  const [item] = list.splice(idx, 1);
  save(guildId, list);
  return item;
}

function clear(guildId) {
  const count = triggers(guildId).length;
  save(guildId, []);
  return count;
}

async function onMessage(message) {
  if (!message.guild || message.author?.bot) return false;
  const list = triggers(message.guild.id);
  if (!list.length) return false;
  const lower = (message.content || '').toLowerCase();
  if (!lower) return false;
  const found = list.find(t => lower.includes(t.trigger.toLowerCase()));
  if (!found) return false;
  const key = `${message.guild.id}:${message.author.id}:${found.trigger.toLowerCase()}`;
  const now = Date.now();
  if (now - (cooldown.get(key) || 0) < 4000) return false;
  cooldown.set(key, now);
  if (cooldown.size > 3000) for (const [k, t] of cooldown) if (now - t > 30000) cooldown.delete(k);
  const text = found.response
    .replace(/\{user\}/gi, `<@${message.author.id}>`)
    .replace(/\{name\}/gi, message.author.username)
    .replace(/\{server\}/gi, message.guild.name);
  const mentionsUser = text.includes(`<@${message.author.id}>`);
  await brut(() => message.channel.send({
    ...payload({ body: text.slice(0, 2000), color: COLORS.blue, footer: `Réponse automatique : ${found.trigger}` }),
    allowedMentions: mentionsUser ? { users: [message.author.id] } : { parse: [] }
  })).catch(() => {});
  return true;
}

module.exports = { KEY, MAX, triggers, save, add, remove, clear, onMessage };
