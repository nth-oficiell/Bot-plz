const tracker = require('../src/tracker');

module.exports = { name: 'guildMemberAdd', execute: member => tracker.onJoin(member) };
