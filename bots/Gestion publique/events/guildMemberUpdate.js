const { checkMember } = require('../src/soutien');
const antiraid = require('../src/antiraid');
const logs = require('../src/logs');

module.exports = {
  name: 'guildMemberUpdate',
  async execute(oldMember, newMember) {
    require('../src/morelogs').memberRoles(oldMember, newMember); require('../src/morelogs').nick(oldMember, newMember);
    try { await checkMember(newMember); } catch (e) { console.error(e); }
    try { await require('../src/salonsroles').onUpdate(oldMember, newMember); } catch (e) { console.error('[salons]', e); }
    try { await antiraid.onMemberUpdate(oldMember, newMember); } catch (e) { console.error('[antiraid]', e); }
    try { await require('../src/quota').onMemberUpdate(oldMember, newMember); } catch (e) { console.error('[quota]', e); }
    try { await require('../src/roleperso').onMemberUpdate(oldMember, newMember); } catch (e) { console.error('[roleperso]', e); }
    try { await logs.boostChange(oldMember, newMember); } catch (e) { console.error('[logs]', e); }
  },
};
