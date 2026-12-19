const logs = require('../src/logs');

module.exports = {
  name: 'messageDelete',
  async execute(message) {
    try { await logs.messageDelete(message); } catch (e) { console.error('[logs]', e); }
  },
};
