const logs = require('../src/logs');
const automod = require('../src/automod');

module.exports = {
  name: 'messageUpdate',
  async execute(oldMessage, newMessage) {
    try { await logs.messageUpdate(oldMessage, newMessage); } catch (e) { console.error('[logs]', e); }
    try { await automod.onEdit(oldMessage, newMessage); } catch (e) { console.error('[automod]', e); }
  },
};
