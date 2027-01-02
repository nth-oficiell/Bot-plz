require('../src/cmds');
const fiches = require('../src/fiches');

module.exports = { name: 'guildBanAdd', execute: ban => fiches.surBan(ban) };
