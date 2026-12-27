const { Events } = require('discord.js');
const auto = require('../src/auto');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(ready, client, sub) {
    // Bot arrêté moins de 30 s après son démarrage : ne rien écrire par-dessus le nouveau.
    const run = () => client.isReady() && auto.tick(client, sub).catch(e => console.error('[backup]', e.message));
    const timer = setInterval(() => {
      if (!client.isReady()) return clearInterval(timer);
      run();
    }, 5 * 60 * 1000);
    timer.unref?.();
    setTimeout(run, 30000).unref?.();
  },
};
