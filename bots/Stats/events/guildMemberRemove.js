const tracker = require('../src/tracker');

module.exports = { name: 'guildMemberRemove', execute: member => tracker.onLeave(member) };
