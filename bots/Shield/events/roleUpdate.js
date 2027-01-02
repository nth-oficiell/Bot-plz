const protections = require('../src/utils/protections');

module.exports = {
  name: 'roleUpdate',
  async execute(...args) {
    await protections.onRoleUpdate(...args);
  },
};
