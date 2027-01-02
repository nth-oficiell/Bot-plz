module.exports = {
  name: 'roleUpdate',
  async execute(...args) {
    require('../src/morelogs').roleUpdate(...args);
  },
};
