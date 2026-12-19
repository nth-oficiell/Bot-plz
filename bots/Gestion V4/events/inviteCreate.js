const invites = require('../src/invites');

module.exports = {
  name: 'inviteCreate',
  async execute(invite) {
    try { invites.onInviteCreate(invite); } catch (e) { console.error('[invites]', e); }
  }
};
