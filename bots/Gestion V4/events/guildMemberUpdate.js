const { checkMember } = require('../src/soutien');

module.exports = {
  name: 'guildMemberUpdate',
  async execute(oldMember, newMember) {
    try { await checkMember(newMember); } catch (e) { console.error('[soutien]', e); }
  }
};
