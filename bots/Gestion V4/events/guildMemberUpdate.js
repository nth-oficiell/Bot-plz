const { checkMember } = require('../src/soutien');
const antiraid = require('../src/antiraid');
const logs = require('../src/logs');
const salonsroles = require('../src/salonsroles');

module.exports = {
  name: 'guildMemberUpdate',
  async execute(oldMember, newMember) {
    try { require('../src/prison').onUpdate(oldMember, newMember); } catch (e) { console.error('[prison]', e); }
    try { await checkMember(newMember); } catch (e) { console.error('[soutien]', e); }
    try { await salonsroles.onUpdate(oldMember, newMember); } catch (e) { console.error('[salonsroles]', e); }
    try { await antiraid.onMemberUpdate(oldMember, newMember); } catch (e) { console.error('[antiraid]', e); }
    try { await logs.boostChange(oldMember, newMember); } catch (e) { console.error('[logs]', e); }
  }
};
