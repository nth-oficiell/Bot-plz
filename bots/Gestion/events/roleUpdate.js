const antiraid = require('../src/antiraid');

module.exports = {
  name: 'roleUpdate',
  async execute(...args) {
    try { await antiraid.onRoleUpdate(...args); } catch (e) { console.error('[antiraid roleUpdate]', e); }
  },
};
