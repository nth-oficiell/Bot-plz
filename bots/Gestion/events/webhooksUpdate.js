const antiraid = require('../src/antiraid');

module.exports = {
  name: 'webhooksUpdate',
  async execute(...args) {
    try { await antiraid.onWebhooksUpdate(...args); } catch (e) { console.error('[antiraid webhooksUpdate]', e); }
  },
};
