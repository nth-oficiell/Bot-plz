const { onJoin } = require('../src/joinsettings');
const ghostping = require('../src/ghostping');
const { checkMember, start } = require('../src/soutien');
const autorole = require('../src/autorole');
const salonsroles = require('../src/salonsroles');
const invites = require('../src/invites');
const logs = require('../src/logs');
const antiraid = require('../src/antiraid');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try { if (await antiraid.onJoin(member)) return; } catch (e) { console.error('[antiraid]', e); }
    try { start(member.client); await onJoin(member); } catch (e) { console.error('[joinsettings]', e); }
    let enPrison = false; // un prisonnier de retour ne reçoit pas les rôles d'arrivée
    try { enPrison = await require('../src/prison').onJoin(member); } catch (e) { console.error('[prison]', e); }
    if (!enPrison) {
      try { await autorole.onJoin(member); } catch (e) { console.error('[autorole]', e); }
      try { await salonsroles.onJoin(member); } catch (e) { console.error('[salonsroles]', e); }
      try { await checkMember(member); } catch (e) { console.error('[soutien]', e); }
    }
    try { await ghostping.onJoin(member); } catch (e) { console.error('[ghostping]', e); }
    try { await invites.onJoin(member); } catch (e) { console.error('[invites]', e); }
    try { await logs.memberJoin(member); } catch (e) { console.error('[logs]', e); }
  }
};
