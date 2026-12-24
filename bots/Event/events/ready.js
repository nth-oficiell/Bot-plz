const { Events } = require('discord.js');
const { tick } = require('../src/event');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(_ready, client) {
    const run = () => tick(client).catch(e => console.error('[event]', e));
    const timer = setInterval(() => {
      if (!client.token) return clearInterval(timer); // bot arrete
      run();
    }, 30000);
    await run();
  }
};
