const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');
const logs = require('./logs');

const KEY = 'automod';
const DEFAULTS = { antilink: false, antiinvite: false };
const LINKS = /(https?:\/\/|www\.)\S+/i;
const INVITES = /(discord\.(gg|com\/invite|me)\/|discordapp\.com\/invite\/)\S+/i;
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
  return false;
}

module.exports = { KEY, DEFAULTS, settings, onMessage };
