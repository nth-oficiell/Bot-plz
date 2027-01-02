const db = require('../src/utils/db');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    const entry = db.guild(member.guild.id).blacklist[member.id];
    if (entry) return member.ban({ reason: `Blacklist : ${entry.reason}` }).catch(() => {});
    try { if (await require('../src/utils/protections').onJoin(member)) return; } catch (e) { console.error('[protections]', e); }
    try { if (await require('../src/utils/joinguard').onJoin(member)) return; } catch (e) { console.error('[joinguard]', e); }
    try { await require('../src/utils/raiddoux').onJoin(member); } catch (e) { console.error('[raid doux]', e); }
  },
};
