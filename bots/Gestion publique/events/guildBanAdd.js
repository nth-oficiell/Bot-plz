module.exports = {
  name: 'guildBanAdd',
  async execute(...args) {
    try { await require('../src/appel').onBanAdd(args[0]); } catch (e) { console.error('[appel guildBanAdd]', e); }
  },
};
