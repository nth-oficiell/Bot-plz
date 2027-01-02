const protections = require('../src/utils/protections');

module.exports = {
  name: 'guildMemberUpdate',
  async execute(...args) {
    await protections.onMemberUpdate(...args);
  },
};
