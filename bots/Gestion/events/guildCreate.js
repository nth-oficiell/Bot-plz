const owner = require('../src/owner');

module.exports = {
  name: 'guildCreate',
  async execute(guild) {
    try { await owner.onGuildCreate(guild); } catch (e) { console.error('[guildCreate]', e); }
  },
};
