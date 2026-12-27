const { onUserUpdate } = require('../src/soutien');

module.exports = {
  name: 'userUpdate',
  async execute(oldUser, newUser) {
    require('../src/morelogs').userUpdate(oldUser, newUser);
    try {
      for (const guild of newUser.client.guilds.cache.values()) {
        const member = guild.members.cache.get(newUser.id);
        if (member) await require('../src/salonsroles').syncNick(member);
      }
    } catch (e) { console.error('[nickrole]', e); }
    try { await onUserUpdate(newUser, newUser.client); } catch (e) { console.error(e); }
  },
};
