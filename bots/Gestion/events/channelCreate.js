module.exports = {
  name: 'channelCreate',
  async execute(...args) {
    require('../src/morelogs').channelCreate(...args);
  },
};
