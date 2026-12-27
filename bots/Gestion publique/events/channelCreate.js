const antiraid = require('../src/antiraid');

module.exports = {
  name: 'channelCreate',
  async execute(...args) {
    require('../src/morelogs').channelCreate(...args);
    try { await antiraid.onChannelCreate(...args); } catch (e) { console.error('[antiraid channelCreate]', e); }
  },
};
