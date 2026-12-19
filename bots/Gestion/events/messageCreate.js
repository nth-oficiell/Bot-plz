const { onMessage } = require('../src/container');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    try { await onMessage(message); } catch (e) { console.error(e); }
  },
};
