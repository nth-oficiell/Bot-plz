const owner = require('../src/owner');
const owners = require('../src/owners');
const ajout = require('../src/ajout');
const invites = require('../src/invites');

module.exports = {
  name: 'guildCreate',
  async execute(guild, client, sub) {
    if (!(await ajout.check(guild, owners.primary() || (sub?.ownerId ? String(sub.ownerId) : null)))) return;
    invites.cacheGuild(guild).catch((e) => console.error('[invites]', e));
    try { await owner.onGuildCreate(guild); } catch (e) { console.error('[guildCreate]', e); }
  },
};
