const protections = require('../src/utils/protections');

module.exports = {
  name: 'guildUpdate',
  async execute(...args) {
    await protections.onGuildUpdate(...args);
  },
};
