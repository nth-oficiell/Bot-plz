const antiraid = require('../src/antiraid');

module.exports = {
  name: 'channelDelete',
  async execute(...args) {
    try { await antiraid.onChannelDelete(...args); } catch (e) { console.error('[antiraid channelDelete]', e); }
  },
};
