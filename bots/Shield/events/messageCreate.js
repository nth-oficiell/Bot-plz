const runtime = require('../src/runtime');
const engine = require('../src/utils/engine');
const op = require('../src/op');
const protections = require('../src/utils/protections');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild || message.author.bot) return;
    try {
      if (await op.handleMessage(message)) return;
      if (await protections.onMessage(message)) return;
      if (await runtime.onPrefixMessage(message, client)) return;
      await engine.onMessage(message);
    } catch (err) { console.error(err); }
  },
};
