module.exports = {
  name: 'channelUpdate',
  async execute(...args) {
    require('../src/morelogs').channelUpdate(...args);
  },
};
