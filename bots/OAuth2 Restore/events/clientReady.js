const { Events } = require('discord.js');
const web = require('../src/web');

// Le manager appelle execute(...args, client, sub). Pour ClientReady, Discord passe deja le client
// en premier argument : on retrouve l'abonnement (sub) dans les arguments.
function findSub(args) {
  for (let i = args.length - 1; i >= 0; i--) {
    const a = args[i];
    if (a && typeof a === 'object' && a.id !== undefined && a.product !== undefined) return a;
  }
  return {};
}

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client, ...rest) {
    const sub = findSub(rest);
    // Ferme le serveur web quand le manager arrete ou redemarre le bot (libere le port).
    if (!client.__oauth2RestoreDestroyHooked) {
      client.__oauth2RestoreDestroyHooked = true;
      const original = client.destroy.bind(client);
      client.destroy = () => {
        try { web.stop(sub); } catch (e) { console.error('[oauth2-restore] arret serveur web :', e.message); }
        return original();
      };
    }
    web.start(sub, client);
  }
};
