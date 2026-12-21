const op = require('../src/op');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    try {
      await op.handleMessage(message);
    } catch (e) {
      console.error('[op]', e);
    }
  },
};
