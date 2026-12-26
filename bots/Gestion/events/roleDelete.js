const antiraid = require('../src/antiraid');

module.exports = {
  name: 'roleDelete',
  async execute(...args) {
    require('../src/morelogs').roleDelete(...args);
    try { await antiraid.onRoleDelete(...args); } catch (e) { console.error('[antiraid roleDelete]', e); }
  },
};
