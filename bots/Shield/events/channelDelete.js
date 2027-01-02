const protections = require('../src/utils/protections');

module.exports = {
  name: 'channelDelete',
  async execute(...args) {
    await protections.onChannelDelete(...args);
  },
};
