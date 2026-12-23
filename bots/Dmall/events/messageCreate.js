const { Events } = require('discord.js');
const botconfig = require('../src/botconfig');
const optout = require('../src/optout');
const panel = require('../src/panel');
const op = require('../src/op');
const prefixes = require('../src/prefixes');
const commands = require('../src/commands');

// Messages privés : .dm off / .dm on / .dm (exclusion des envois DMall).
async function dmSetting(message, arg, p) {
  const action = String(arg || '').toLowerCase();
  const id = message.author.id;
  if (action === 'off') {
    optout.setOptedOut(id, true);
    return message.channel.send(`Tu ne recevras plus les messages privés. \`${p}dm on\` pour les réactiver.`).catch(() => {});
  }
  if (action === 'on') {
    optout.setOptedOut(id, false);
    return message.channel.send(`Tu recevras de nouveau les messages privés. \`${p}dm off\` pour les refuser.`).catch(() => {});
  }
  const out = optout.isOptedOut(id);
  return message.channel
    .send(
      out
        ? `Tu ne reçois pas les messages privés. \`${p}dm on\` pour les accepter.`
        : `Tu reçois les messages privés. \`${p}dm off\` pour les refuser.`
    )
    .catch(() => {});
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message || message.author?.bot || !message.content) return;
      if (await op.handleMessage(message)) return;
      const content = message.content;
      const defaultPrefix = botconfig.get().prefix;

      if (!message.guild) {
        if (content.startsWith(defaultPrefix)) {
          const parts = content.slice(defaultPrefix.length).trim().split(/\s+/);
          if (parts[0]?.toLowerCase() === 'dm') await dmSetting(message, parts[1], defaultPrefix);
        }
        return;
      }

      // Prefixe du serveur (.prefix ...) ou, a defaut, prefixe du bot.
      const prefix = prefixes.current(message.guild.id);
      const mention = new RegExp(`^<@!?${client?.user?.id}>`);
      if (client?.user?.id && mention.test(content)) {
        await message.reply({ content: `Mon préfixe est \`${prefix}\``, allowedMentions: { parse: [] } }).catch(() => {});
        return;
      }
      if (!content.startsWith(prefix)) return;
      const parts = content.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
      const cmd = parts[0]?.toLowerCase();
      if (!cmd) return;
      try {
        if (cmd === 'dmall') await panel.openPanel(message, client);
        else if (cmd === 'dm') await dmSetting(message, parts[1], prefix);
        else if (cmd === 'stop') await panel.stopCommand(message);
        else if (cmd === 'reset') await panel.resetCommand(message);
        else await commands.handle(message, cmd, parts.slice(1), client, prefix);
      } catch (err) {
        console.error(`[commande:${cmd}]`, err);
        message.reply({ content: `Erreur: ${err.message}`, allowedMentions: { parse: [] } }).catch(() => {});
      }
    } catch (e) {
      console.error('[dmall]', e);
    }
  },
};
