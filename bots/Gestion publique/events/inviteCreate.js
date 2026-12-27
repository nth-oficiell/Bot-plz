module.exports = { name: 'inviteCreate', async execute(invite) { require('../src/morelogs').inviteCreate(invite); require('../src/invites').onInviteCreate(invite); } };
