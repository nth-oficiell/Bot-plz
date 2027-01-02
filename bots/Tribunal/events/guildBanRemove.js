require('../src/cmds');
const fiches = require('../src/fiches');

module.exports = { name: 'guildBanRemove', execute: ban => fiches.surDeban(ban) };
