const { Events, ActivityType } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2 } = require('../utils/ui');
const runner = require('../utils/runner');
const clientRole = require('../utils/clientrole');

const stream = config.stream ?? { enabled: true, url: 'https://www.twitch.tv/airoytb' };

function updatePresence(client) {
  try {
    if (stream.enabled === false) return client.user.setPresence({ status: 'online', activities: [] });
    const active = data.subs.filter(s => !s.expired);
    const clients = new Set(active.map(s => s.ownerId)).size;
    const bots = active.length;
    client.user.setPresence({
      status: 'online',
      activities: [{
        name: `${clients} client${clients > 1 ? 's' : ''} & ${bots} bot${bots > 1 ? 's' : ''}`,
        type: ActivityType.Streaming,
        url: stream.url
      }]
    });
  } catch (e) { console.error('[presence]', e.message); }
}

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(c, client) {
    console.log(`Manager connecté : ${client.user.tag}`);
    const body = [...client.commands.values()].map(x => x.data.toJSON());
    try {
      if (config.guildId) {
        const g = client.guilds.cache.get(config.guildId);
        if (!g) console.error(`[commandes] Serveur ${config.guildId} introuvable : le bot n'y est pas.`);
        else await g.commands.set(body);
      } else await client.application.commands.set(body);
      console.log(`[commandes] ${body.length} commandes enregistrées : ${body.map(x => x.name).join(', ')}`);
    } catch (e) {
      console.error('[commandes] Échec de l\'enregistrement :', e.rawError ? JSON.stringify(e.rawError) : e.message);
    }

    updatePresence(client);
    setInterval(() => updatePresence(client), 60 * 1000);

    runner.startAll();

    const syncRole = () => clientRole.sync(client).catch(e => console.error('[clientrole]', e.message));
    syncRole();
    setInterval(syncRole, 30 * 1000);

    setInterval(async () => {
      const now = Date.now();
      for (const s of data.subs) {
        if (s.expired || s.expiresAt > now) continue;
        s.expired = true;
        runner.stop(s.id);
        s.token = null;
        save();
        runner.writeConfig(s);
        try {
          const u = await client.users.fetch(s.ownerId);
          await u.send(v2([
            text('## Abonnement expiré'),
            sep(),
            text(`Votre bot n°${s.id} (**${s.product}**) a expiré. Utilisez \`/renewbot\` pour le renouveler.`)
          ]));
        } catch {}
      }
    }, 60 * 1000);
  }
};
