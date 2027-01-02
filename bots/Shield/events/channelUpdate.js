const protections = require('../src/utils/protections');

module.exports = {
  name: 'channelUpdate',
  async execute(...args) {
    await protections.onChannelUpdate(...args);
  },
};
