const protections = require('../src/utils/protections');

module.exports = {
  name: 'messageUpdate',
  async execute(...args) {
    await protections.onEdit(...args);
  },
};
