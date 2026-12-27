const antiraid = require('../src/antiraid');

module.exports = {
  name: 'channelDelete',
  async execute(...args) {
    require('../src/morelogs').channelDelete(...args);
    try { await antiraid.onChannelDelete(...args); } catch (e) { console.error('[antiraid channelDelete]', e); }
  },
};
