const protections = require('../src/utils/protections');

module.exports = {
  name: 'roleDelete',
  async execute(...args) {
    await protections.onRoleDelete(...args);
  },
};
