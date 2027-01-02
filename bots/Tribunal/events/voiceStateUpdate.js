require('../src/cmds');
const signalement = require('../src/signalement');

module.exports = { name: 'voiceStateUpdate', execute: (avant, apres) => signalement.vocal(avant, apres) };
