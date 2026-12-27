const logs = require('../src/logs');
const snipe = require('../src/snipe');

module.exports = {
  name: 'messageDelete',
  async execute(message) {
    try { snipe.onDelete(message); } catch (e) { console.error('[snipe]', e); }
    try { await logs.messageDelete(message); } catch (e) { console.error('[logs]', e); }
  },
};
