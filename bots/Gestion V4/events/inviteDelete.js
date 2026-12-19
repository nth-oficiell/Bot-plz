const invites = require('../src/invites');

module.exports = {
  name: 'inviteDelete',
  async execute(invite) {
    try { invites.onInviteDelete(invite); } catch (e) { console.error('[invites]', e); }
  }
};
