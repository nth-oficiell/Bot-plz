const { onPresence } = require('../src/soutien');

module.exports = {
  name: 'presenceUpdate',
  async execute(oldPresence, newPresence) {
    try { await onPresence(newPresence); } catch (e) { console.error('[soutien]', e); }
  }
};
