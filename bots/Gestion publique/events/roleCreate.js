module.exports = {
  name: 'roleCreate',
  async execute(...args) {
    require('../src/morelogs').roleCreate(...args);
  },
};
