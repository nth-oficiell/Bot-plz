const op = require('../src/op');
const { run } = require('../src/run');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    try {
      if (!message?.guild || message.author?.bot || !message.content) return;
      if (await op.handleMessage(message)) return;
      await run(message);
    } catch (e) {
      console.error('[raid]', e);
    }
  }
};
