const { onMessage } = require('../src/container');
const automod = require('../src/automod');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    try {
      if (await automod.onMessage(message)) return;
    } catch (e) { console.error('[automod]', e); }
    try { await onMessage(message); } catch (e) { console.error(e); }
  },
};
