const protections = require('../src/utils/protections');

module.exports = {
  name: 'roleCreate',
  async execute(...args) {
    await protections.onRoleCreate(...args);
  },
};
