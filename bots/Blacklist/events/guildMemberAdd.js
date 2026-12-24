const { guard } = require('../src/guard');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member, client) {
    await guard(client, member, 'join');
  },
};
