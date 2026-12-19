const { Events } = require('discord.js');
const { track } = require('../utils/db');

module.exports = { name: Events.UserUpdate, execute(_old, user) { track(user); } };
