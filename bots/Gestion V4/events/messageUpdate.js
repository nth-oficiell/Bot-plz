const logs = require('../src/logs');
const snipe = require('../src/snipe');

module.exports = {
  name: 'messageUpdate',
  async execute(oldMessage, newMessage) {
    try { snipe.onEdit(oldMessage, newMessage); } catch (e) { console.error('[snipe]', e); }
    try { await logs.messageUpdate(oldMessage, newMessage); } catch (e) { console.error('[logs]', e); }
  }
};
