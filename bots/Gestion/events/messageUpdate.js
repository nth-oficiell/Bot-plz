const logs = require('../src/logs');

module.exports = {
  name: 'messageUpdate',
  async execute(oldMessage, newMessage) {
    try { await logs.messageUpdate(oldMessage, newMessage); } catch (e) { console.error('[logs]', e); }
  },
};
