const { data, save } = require('./db');

const INTERVAL = 7 * 60 * 1000;

// Même calcul que le statut du manager : les abonnements non expirés.
const countBots = () => data.subs.filter(s => !s.expired).length;

// Renomme le salon seulement si le nombre a changé.
async function update(client, channelId) {
  const channel = await client.channels.fetch(channelId);
  const name = `・🔎：Bots: ${countBots()}`;
  if (channel.name !== name) await channel.setName(name, 'Compteur de bots');
}

function set(guildId, channelId) {
  data.settings[guildId] = { ...data.settings[guildId], compteur: channelId };
  save();
}

function start(client) {
  const run = () => {
    for (const s of Object.values(data.settings)) {
      if (s?.compteur) update(client, s.compteur).catch(e => console.error('[compteur]', e.message));
    }
  };
  run();
  setInterval(run, INTERVAL);
}

module.exports = { countBots, update, set, start };
