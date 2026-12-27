const owner = require('../src/owner');

module.exports = {
  name: 'guildCreate',
  async execute(guild) {
    require('../src/invites').cacheGuild(guild).catch((e) => console.error('[invites]', e));
    try { await owner.onGuildCreate(guild); } catch (e) { console.error('[guildCreate]', e); }
  },
};
