const { onJoin } = require('../src/joinsettings');
const ghostping = require('../src/ghostping');
const { checkMember, start } = require('../src/soutien');
const autorole = require('../src/autorole');
const antiraid = require('../src/antiraid');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try { if (await antiraid.onJoin(member)) return; } catch (e) { console.error('[antiraid]', e); }
    try { start(member.client); await onJoin(member); } catch (e) { console.error(e); }
    try { await autorole.onJoin(member); } catch (e) { console.error(e); }
    try { await ghostping.onJoin(member); } catch (e) { console.error(e); }
    try { await checkMember(member); } catch (e) { console.error(e); }
  },
};
