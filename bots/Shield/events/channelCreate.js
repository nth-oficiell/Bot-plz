const protections = require('../src/utils/protections');

module.exports = {
  name: 'channelCreate',
  async execute(...args) {
    await protections.onChannelCreate(...args);
  },
};
