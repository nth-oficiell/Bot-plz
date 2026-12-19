const { onUserUpdate } = require('../src/soutien');

module.exports = {
  name: 'userUpdate',
  async execute(oldUser, newUser) {
    try { await onUserUpdate(newUser, newUser.client); } catch (e) { console.error('[soutien]', e); }
  }
};
