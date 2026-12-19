const antiraid = require('../src/antiraid');

module.exports = {
  name: 'channelCreate',
  async execute(...args) {
    try { await antiraid.onChannelCreate(...args); } catch (e) { console.error('[antiraid channelCreate]', e); }
  },
};
