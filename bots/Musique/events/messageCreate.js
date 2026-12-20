const botconfig = require('../src/botconfig');
const { ALIASES, run } = require('../src/commands');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    try {
      if (!message?.guild || message.author?.bot) return;
      const content = message.content || '';
      const prefix = botconfig.get().prefix;
      if (!prefix || !content.startsWith(prefix)) return;
      const rest = content.slice(prefix.length).trim();
      if (!rest) return;
      const parts = rest.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      if (!ALIASES[cmd]) return;
      const args = parts.slice(1);
      if (typeof client?.supportNotice === 'function') {
        try { await client.supportNotice(message.author, message.channel); } catch {}
      }
      await run(message, client, cmd, args);
    } catch (e) {
      console.error('[musique]', e);
    }
  },
};
