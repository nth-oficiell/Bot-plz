module.exports = {
  name: 'guildUpdate',
  async execute(...args) {
    require('../src/morelogs').guildUpdate(...args);
  },
};
