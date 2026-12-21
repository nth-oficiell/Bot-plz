module.exports = { name: 'inviteCreate', async execute(invite) { require('../src/invites').onInviteCreate(invite); } };
