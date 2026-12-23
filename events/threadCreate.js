const { Events } = require('discord.js');
const { sendPanel } = require('../handlers/support');

module.exports = {
  name: Events.ThreadCreate,
  async execute(thread, newlyCreated) {
    if (!newlyCreated) return;
    try {
      await sendPanel(thread);
    } catch (e) {
      console.error('[support]', e);
    }
  }
};
