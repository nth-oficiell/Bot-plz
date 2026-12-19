const antiraid = require('../src/antiraid');

module.exports = {
  name: 'guildUpdate',
  async execute(...args) {
    try { await antiraid.onGuildUpdate(...args); } catch (e) { console.error('[antiraid guildUpdate]', e); }
  },
};
