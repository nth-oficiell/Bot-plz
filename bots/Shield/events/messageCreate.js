const runtime = require('../src/runtime');
const engine = require('../src/utils/engine');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild || message.author.bot) return;
    try {
      if (await runtime.onPrefixMessage(message, client)) return;
      await engine.onMessage(message);
    } catch (err) { console.error(err); }
  },
};
