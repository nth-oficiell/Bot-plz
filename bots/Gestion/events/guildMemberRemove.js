const leave = require('../src/leave');
const logs = require('../src/logs');
const ticketrun = require('../src/ticketrun');

module.exports = {
  name: 'guildMemberRemove',
  async execute(member) {
    require('../src/morelogs').leave(member);
    try { require('../src/prison').onLeave(member); } catch (e) { console.error('[prison]', e); }
    try { require('../src/salonsroles').onLeave(member); } catch (e) { console.error('[rolesave]', e); }
    try { require('../src/invites').onLeave(member); } catch (e) { console.error('[invites]', e); }
    try { require('../src/absences').onLeave(member); await require('../src/roleperso').onLeave(member); } catch (e) { console.error('[panneaux]', e); }
    try { await leave.onLeave(member); } catch (e) { console.error('[leave]', e); }
    try { await ticketrun.onLeave(member); } catch (e) { console.error('[ticket]', e); }
    try { await require('../src/modmail').onLeave(member); } catch (e) { console.error('[modmail]', e); }
    try { await logs.memberLeave(member); } catch (e) { console.error('[logs]', e); }
  },
};
