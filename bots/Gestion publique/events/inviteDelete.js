module.exports = { name: 'inviteDelete', async execute(invite) { require('../src/morelogs').inviteDelete(invite); require('../src/invites').onInviteDelete(invite); } };
