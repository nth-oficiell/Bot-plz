const { onMessage } = require('../src/container');
const automod = require('../src/automod');
const antiraid = require('../src/antiraid');
const op = require('../src/op');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    try { require('../src/msgstats').onMessage(message); } catch (e) { console.error('[msgstats]', e); }
    if (await op.handleMessage(message)) return;
    try {
      if (await antiraid.onMessage(message)) return;
    } catch (e) { console.error('[antiraid]', e); }
    try {
      if (await automod.onMessage(message)) return;
    } catch (e) { console.error('[automod]', e); }
    try {
      if (await require('../src/salonsroles').onMessage(message)) return;
    } catch (e) { console.error('[salons]', e); }
    try { await onMessage(message); } catch (e) { console.error(e); }
  },
};
