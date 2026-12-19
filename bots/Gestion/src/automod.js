const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');
const logs = require('./logs');

const KEY = 'automod';
const DEFAULTS = { antilink: false, antiinvite: false, antispam: false, anticaps: false, antimention: false, badwords: [] };
const LINKS = /(https?:\/\/|www\.)\S+/i;
const INVITES = /(discord\.(gg|com\/invite|me)\/|discordapp\.com\/invite\/)\S+/i;
const hits = new Map();
const settings = guildId => store.get(guildId, KEY, DEFAULTS);

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isExempt(message) {
  if (message.author.id === message.guild.ownerId) return true;
  if (owners.isOwner(message.author.id) || buyers.isBuyer(message.author.id)) return true;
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
    logs.COLORS.yellow
  );
}

async function onMessage(message) {
  if (!message.guild || message.author?.bot || !message.author) return false;
  const s = store.peek(message.guild.id, KEY);
  if (!s || isExempt(message)) return false;
  const content = message.content || '';
  if (!content && message.mentions.users.size < 5) return false;

  if (s.antiinvite && INVITES.test(content)) {
    await punish(message, 'Invitation Discord interdite');
    return true;
  }
  if (s.antilink && LINKS.test(content)) {
    await punish(message, 'Lien interdit');
    return true;
  }
  if (s.antimention && (message.mentions.users.size >= 5 || message.mentions.roles.size >= 3)) {
    await punish(message, 'Trop de mentions');
    return true;
  }
  if (s.anticaps) {
    const letters = content.replace(/[^a-zA-ZÀ-ÿ]/g, '');
    if (letters.length >= 8) {
      const upper = letters.replace(/[^A-ZÀ-Þ]/g, '').length;
      if (upper / letters.length >= 0.7) {
        await punish(message, 'Trop de majuscules');
        return true;
      }
    }
  }
  if (Array.isArray(s.badwords) && s.badwords.length) {
    const lower = content.toLowerCase();
    const found = s.badwords.find(w => new RegExp(`(^|[^a-z0-9])${escapeRegex(w)}([^a-z0-9]|$)`, 'i').test(lower));
    if (found) {
      await punish(message, `Mot interdit (\`${found}\`)`);
      return true;
    }
  }
  if (s.antispam) {
    const now = Date.now();
    const key = `${message.guild.id}:${message.author.id}`;
    const times = (hits.get(key) || []).filter(t => now - t < 5000);
    times.push(now);
    hits.set(key, times);
    if (times.length >= 6) {
      hits.delete(key);
      await punish(message, 'Spam détecté');
      return true;
    }
  }
  return false;
}

module.exports = { KEY, DEFAULTS, settings, onMessage };
