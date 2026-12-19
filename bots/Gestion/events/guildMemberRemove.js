const leave = require('../src/leave');
const logs = require('../src/logs');

module.exports = {
  name: 'guildMemberRemove',
  async execute(member) {
    try { await leave.onLeave(member); } catch (e) { console.error('[leave]', e); }
    try { await logs.memberLeave(member); } catch (e) { console.error('[logs]', e); }
  },
};
