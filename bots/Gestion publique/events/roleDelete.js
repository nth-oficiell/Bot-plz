module.exports = {
  name: 'roleDelete',
  async execute(...args) {
    require('../src/morelogs').roleDelete(...args);
  },
};
