const { onMessage } = require('../src/container');
const automod = require('../src/automod');
const antiraid = require('../src/antiraid');
const op = require('../src/op');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    if (await op.handleMessage(message)) return;
    try {
      if (await antiraid.onMessage(message)) return;
    } catch (e) { console.error('[antiraid]', e); }
    try {
      if (await automod.onMessage(message)) return;
    } catch (e) { console.error('[automod]', e); }
    try { await onMessage(message); } catch (e) { console.error(e); }
  },
};
