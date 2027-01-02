module.exports = {
  name: 'channelDelete',
  async execute(...args) {
    require('../src/morelogs').channelDelete(...args);
  },
};
