const { Events } = require('discord.js');
const botconfig = require('../src/botconfig');
const { run } = require('../src/run');

module.exports = {
  name: Events.MessageCreate,
  async execute(message) {
    try {
      if (!message?.guild || message.author?.bot || !message.content) return;
      const prefix = botconfig.get().prefix;
      const content = message.content.trim();
      if (content.toLowerCase() !== `${prefix}everyone`.toLowerCase()) return;
      await run(message);
    } catch (e) {
      console.error('[everyone]', e);
    }
  }
};
