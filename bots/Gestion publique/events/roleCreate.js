const antiraid = require('../src/antiraid');

module.exports = {
  name: 'roleCreate',
  async execute(...args) {
    require('../src/morelogs').roleCreate(...args);
    try { await antiraid.onRoleCreate(...args); } catch (e) { console.error('[antiraid roleCreate]', e); }
  },
};
