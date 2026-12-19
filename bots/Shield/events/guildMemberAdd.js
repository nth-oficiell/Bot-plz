const db = require('../src/utils/db');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    const entry = db.guild(member.guild.id).blacklist[member.id];
    if (entry) member.ban({ reason: `Blacklist : ${entry.reason}` }).catch(() => {});
  },
};
