const { Events } = require('discord.js');
const botconfig = require('../src/botconfig');
const optout = require('../src/optout');
const panel = require('../src/panel');
const op = require('../src/op');
const { container } = require('../src/ui');

function isBotMention(content, client) {
  const id = client?.user?.id;
  if (!id) return false;
  const t = content.trim();
  return t === `<@${id}>` || t === `<@!${id}>`;
}

function dmReply(status, body, hint) {
  return container('Messages privés', `**Statut** · \`${status}\`\n${body}\n-# ${hint}`);
}

async function dmSetting(message, arg) {
  const p = botconfig.get().prefix;
  const action = String(arg || '').toLowerCase();
  const id = message.author.id;
  if (action === 'off') {
    const changed = optout.setOptedOut(id, true);
    return message.channel.send(dmReply('Exclu',
      changed ? 'Tu ne recevras plus les messages privés.' : 'Tu es déjà exclu des messages privés.',
      `\`${p}dm on\` pour les réactiver.`)).catch(() => {});
  }
  if (action === 'on') {
    const changed = optout.setOptedOut(id, false);
    return message.channel.send(dmReply('Accepté',
      changed ? 'Tu recevras de nouveau les messages privés.' : "Tu n'es pas exclu des messages privés.",
      `\`${p}dm off\` pour les refuser.`)).catch(() => {});
  }
  const out = optout.isOptedOut(id);
  return message.channel.send(dmReply(out ? 'Exclu' : 'Accepté',
    out ? 'Tu ne reçois pas les messages privés.' : 'Tu reçois les messages privés.',
    `\`${p}dm off\` pour refuser · \`${p}dm on\` pour accepter.`)).catch(() => {});
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message || message.author?.bot || !message.content) return;
      if (await op.handleMessage(message)) return;
      const content = message.content;
      const prefix = botconfig.get().prefix;

      if (!message.guild) {
        if (content.startsWith(prefix)) {
          const parts = content.slice(prefix.length).trim().split(/\s+/);
          if (parts[0]?.toLowerCase() === 'dm') await dmSetting(message, parts[1]);
        }
        return;
      }

      const first = content.trim().split(/\s+/)[0]?.toLowerCase();
      if (isBotMention(content, client) || first === `${prefix}dmall`.toLowerCase()) {
        await panel.openPanel(message, client);
        return;
      }
      if (!content.startsWith(prefix)) return;
      const parts = content.slice(prefix.length).trim().split(/\s+/);
      const cmd = parts[0]?.toLowerCase();
      if (cmd === 'dm') await dmSetting(message, parts[1]);
      else if (cmd === 'stop') await panel.stopCommand(message);
      else if (cmd === 'reset') await panel.resetCommand(message);
    } catch (e) {
      console.error('[dmall]', e);
    }
  },
};
