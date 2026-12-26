const antiraid = require('../src/antiraid');

module.exports = {
  name: 'guildUpdate',
  async execute(...args) {
    require('../src/morelogs').guildUpdate(...args);
    try { await antiraid.onGuildUpdate(...args); } catch (e) { console.error('[antiraid guildUpdate]', e); }
  },
};
