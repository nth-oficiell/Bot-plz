const antiraid = require('../src/antiraid');

module.exports = {
  name: 'channelUpdate',
  async execute(...args) {
    try { await antiraid.onChannelUpdate(...args); } catch (e) { console.error('[antiraid channelUpdate]', e); }
  },
};
