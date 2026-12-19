const antiraid = require('../src/antiraid');

module.exports = {
  name: 'guildBanAdd',
  async execute(...args) {
    try { await antiraid.onBanAdd(...args); } catch (e) { console.error('[antiraid guildBanAdd]', e); }
  },
};
