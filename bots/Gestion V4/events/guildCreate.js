const botconfig = require('../src/botconfig');
const ajout = require('../src/ajout');
const invites = require('../src/invites');

module.exports = {
  name: 'guildCreate',
  async execute(guild, client, sub) {
    const id = botconfig.get().ownerId || sub?.ownerId;
    guild.__ajout = ajout.check(guild, id ? String(id) : null); // lu par utils/arrivee.js : pas de « est arrivé » si le bot repart
    if (await guild.__ajout) invites.cacheGuild(guild).catch((e) => console.error('[invites]', e));
  },
};
