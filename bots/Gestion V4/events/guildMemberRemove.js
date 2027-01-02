const leave = require('../src/leave');
const logs = require('../src/logs');
const ticketrun = require('../src/ticketrun');
const salonsroles = require('../src/salonsroles');

module.exports = {
  name: 'guildMemberRemove',
  async execute(member) {
    try { require('../src/prison').onLeave(member); } catch (e) { console.error('[prison]', e); }
    try { salonsroles.onLeave(member); } catch (e) { console.error('[salonsroles]', e); }
    try { await leave.onLeave(member); } catch (e) { console.error('[leave]', e); }
    try { await ticketrun.onLeave(member); } catch (e) { console.error('[ticket]', e); }
    try { await logs.memberLeave(member); } catch (e) { console.error('[logs]', e); }
  }
};
