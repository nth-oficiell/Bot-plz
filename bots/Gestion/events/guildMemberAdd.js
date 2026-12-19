const { onJoin } = require('../src/joinsettings');
const ghostping = require('../src/ghostping');
const { checkMember, start } = require('../src/soutien');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try { start(member.client); await onJoin(member); } catch (e) { console.error(e); }
    try { await ghostping.onJoin(member); } catch (e) { console.error(e); }
    try { await checkMember(member); } catch (e) { console.error(e); }
  },
};
