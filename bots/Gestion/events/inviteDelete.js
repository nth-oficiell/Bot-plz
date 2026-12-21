module.exports = { name: 'inviteDelete', async execute(invite) { require('../src/invites').onInviteDelete(invite); } };
