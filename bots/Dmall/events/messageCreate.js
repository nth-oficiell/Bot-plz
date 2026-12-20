const { Events } = require('discord.js');
const botconfig = require('../src/botconfig');
const optout = require('../src/optout');
const panel = require('../src/panel');
const { container } = require('../src/ui');

function isBotMention(content, client) {
  const id = client?.user?.id;
  if (!id) return false;
  const t = content.trim();
  return t === `<@${id}>` || t === `<@!${id}>`;
}

async function dmSetting(message, arg) {
  const p = botconfig.get().prefix;
  const action = String(arg || '').toLowerCase();
  const id = message.author.id;
  if (action === 'off') {
    const changed = optout.setOptedOut(id, true);
    return message.channel.send(container('Messages prives', changed
      ? `Tu ne recevras plus les messages prives de ce bot.\nUtilise \`${p}dm on\` pour les reactiver.`
      : `Tu es deja exclu des messages prives de ce bot.\nUtilise \`${p}dm on\` pour les reactiver.`)).catch(() => {});
  }
  if (action === 'on') {
    const changed = optout.setOptedOut(id, false);
    return message.channel.send(container('Messages prives', changed
      ? 'Tu recevras de nouveau les messages prives de ce bot.'
      : `Tu n'es pas exclu des messages prives de ce bot.\nUtilise \`${p}dm off\` pour les refuser.`)).catch(() => {});
  }
  const status = optout.isOptedOut(id) ? 'exclu (tu ne recois pas les MP)' : 'accepte (tu recois les MP)';
  return message.channel.send(container('Messages prives', `**Statut :** ${status}\n\nUtilisation : \`${p}dm off\` pour refuser les MP, \`${p}dm on\` pour les accepter.`)).catch(() => {});
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message || message.author?.bot || !message.content) return;
      const content = message.content;
      const prefix = botconfig.get().prefix;

      if (!message.guild) {
        if (content.startsWith(prefix)) {
          const parts = content.slice(prefix.length).trim().split(/\s+/);
          if (parts[0]?.toLowerCase() === 'dm') await dmSetting(message, parts[1]);
        }
        return;
      }

      if (isBotMention(content, client) || content.toLowerCase() === `${prefix}dmall`.toLowerCase()) {
        await panel.openPanel(message, client);
        return;
      }
      if (!content.startsWith(prefix)) return;
      const parts = content.slice(prefix.length).trim().split(/\s+/);
      if (parts[0]?.toLowerCase() === 'dm') await dmSetting(message, parts[1]);
    } catch (e) {
      console.error('[dmall]', e);
    }
  }
};
