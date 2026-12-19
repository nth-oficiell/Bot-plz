const { onMessage } = require('../src/container');
const automod = require('../src/automod');
const antiraid = require('../src/antiraid');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    try {
      if (await antiraid.onMessage(message)) return;
    } catch (e) { console.error('[antiraid]', e); }
    try {
      if (await automod.onMessage(message)) return;
    } catch (e) { console.error('[automod]', e); }
    try { await onMessage(message); } catch (e) { console.error(e); }
  },
};
