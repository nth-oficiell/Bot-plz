const protections = require('../src/utils/protections');

module.exports = {
  name: 'guildBanAdd',
  async execute(...args) {
    await protections.onBanAdd(...args);
  },
};
