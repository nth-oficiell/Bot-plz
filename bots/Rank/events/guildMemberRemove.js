const annonces = require('../src/annonces');

module.exports = { name: 'guildMemberRemove', execute: member => annonces.refresh(member.guild) };
