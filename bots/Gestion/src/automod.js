const { ContainerBuilder, TextDisplayBuilder, MessageFlags } = require('discord.js');
const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');
const logs = require('./logs');

const KEY = 'automod';
const DEFAULTS = { antilink: false, antiinvite: false, antiscam: true, words: [] };
const LINKS = /(https?:\/\/|www\.)\S+/i;
const INVITES = /(discord\.(gg|com\/invite|me)\/|discordapp\.com\/invite\/)\S+/i;
// Liens d'arnaque connus : faux Nitro, faux Steam, faux Discord. Bloqués partout, sauf si +antiscam off.
const SCAM = [
  /(?:free|gratuit)\S*\s*(?:discord\s*)?nitro/i,
  /https?:\/\/(?!(?:www\.)?(?:discord\.com|discord\.gg|discordapp\.com|discord\.gift)\b)[^\s\/]*d[il1]s?c[o0]r?d[^\s\/]*\.(?!com\b|gg\b)[a-z]{2,}/i,
  /https?:\/\/(?!(?:www\.|store\.|help\.)?(?:steamcommunity\.com|steampowered\.com)\b)[^\s\/]*st[e3]a?m[^\s\/]*\.[a-z]{2,}/i,
  /(?:nitro|airdrop|giveaway).{0,40}https?:\/\/\S+\.(?:ru|xyz|click|top|gift|shop)\b/i,
];
const isScam = t => SCAM.some(r => r.test(t));
const settings = guildId => store.get(guildId, KEY, DEFAULTS);

function isExempt(message) {
  if (message.author.id === message.guild.ownerId) return true;
  if (owners.isOwner(message.author.id) || buyers.isBuyer(message.author.id)) return true;
  if (store.peek(message.guild.id, 'raid')?.whitelist?.includes(message.author.id)) return true;
  const member = message.member;
  if (!member) return false;
  if (member.permissions?.has(P.Administrator) || member.permissions?.has(P.ManageMessages)) return true;
  return false;
}

async function punish(message, reason) {
  const snippet = (message.content || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  await message.delete().catch(() => {});
  await logs.sendLog(
    message.guild,
    'Automod',
    `**Membre :** <@${message.author.id}> (\`${message.author.tag}\`)\n**Salon :** <#${message.channelId}>\n**Raison :** ${reason}\n**Message :** ${snippet || '*Aucun texte*'}`,
    null,
    'raidlog'
  );
}

// Filtre de mots à paliers : 1re fois le message est effacé, puis 10 min, 1 h et 1 jour d'exclusion. Compté sur 24 h.
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o').replace(/[$5]/g, 's').replace(/7/g, 't');
const strikes = new Map();
const TIERS = [0, 10 * 60_000, 3600_000, 86400_000];
const tierText = ['message effacé', 'exclu 10 min', 'exclu 1 h', 'exclu 1 jour'];
// Chaque mot de la liste n'est préparé qu'une fois, pas à chaque message.
const ready = new Map();
function test(word) {
  let t = ready.get(word);
  if (!t) {
    const x = norm(word).trim();
    const re = x && !x.includes(' ') && new RegExp(`(^|[^a-z0-9])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`);
    t = !x ? () => false : !re ? n => n.includes(x) : (n, squeezed) => (n.includes(x) && re.test(n)) || (x.length >= 5 && squeezed.includes(x));
    if (ready.size > 5000) ready.clear();
    ready.set(word, t);
  }
  return t;
}
function badWord(content, words) {
  const n = norm(content), squeezed = n.replace(/[^a-z0-9]/g, '');
  return words.find(w => test(w)(n, squeezed));
}
async function filterWords(message, words) {
  const w = badWord(message.content, words);
  if (!w) return false;
  const k = `${message.guild.id}:${message.author.id}`, now = Date.now();
  const list = (strikes.get(k) || []).filter(t => now - t < 86400_000); list.push(now); strikes.set(k, list);
  const level = Math.min(list.length, TIERS.length) - 1;
  if (TIERS[level]) await message.member?.timeout(TIERS[level], `Filtre de mots (${list.length}e fois)`).catch(() => {});
  await punish(message, `Mot interdit (${list.length}e fois en 24 h : ${tierText[level]})`);
  const c = require('./ui').card(0xED4245, ['## Mot interdit', `<@${message.author.id}> ce mot est interdit ici. ${level ? `Tu es ${tierText[level]}.` : 'La prochaine fois, ce sera une exclusion.'}`]);
  const warn = await message.channel.send({ components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { users: [message.author.id] } }).catch(() => null);
  if (warn) setTimeout(() => warn.delete().catch(() => {}), 8000).unref?.();
  return true;
}

async function onMessage(message) {
  if (!message.guild || message.author?.bot || !message.author) return false;
  const s = { ...DEFAULTS, ...(store.peek(message.guild.id, KEY) || {}) };
  const content = message.content || '';
  if (!content || isExempt(message)) return false;

  if (s.antiscam && isScam(content)) {
    await punish(message, 'Lien d’arnaque (faux Nitro, faux Steam…)');
    return true;
  }

  if (s.words?.length && await filterWords(message, s.words)) return true;

  if (s.antiinvite && INVITES.test(content)) {
    await punish(message, 'Invitation Discord interdite');
    return true;
  }
  if (s.antilink && LINKS.test(content)) {
    await punish(message, 'Lien interdit');
    return true;
  }
  return false;
}

// Message modifié : même contrôle qu'à l'envoi, sinon il suffisait d'écrire un mot puis d'y ajouter un lien.
async function onEdit(before, message) {
  // Sans date de modification, Discord vient seulement d'ajouter l'aperçu d'un lien.
  if (!message?.guild || !message.editedTimestamp || message.author?.bot || before?.content === message.content) return false;
  if (message.partial) await message.fetch().catch(() => null);
  if (!message.author) return false;
  // Sans le membre, on ne sait pas s'il fait partie du staff : on ne touche à rien.
  if (!message.member && !await message.guild.members.fetch(message.author.id).catch(() => null)) return false;
  return onMessage(message);
}

module.exports = { KEY, DEFAULTS, settings, onMessage, onEdit, isScam, badWord };
