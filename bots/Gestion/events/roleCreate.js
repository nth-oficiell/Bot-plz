const antiraid = require('../src/antiraid');

module.exports = {
  name: 'roleCreate',
  async execute(...args) {
    try { await antiraid.onRoleCreate(...args); } catch (e) { console.error('[antiraid roleCreate]', e); }
  },
};
