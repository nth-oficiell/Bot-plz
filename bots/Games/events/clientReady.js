require('../src/cmds'); // les commandes et les réglages, avant la première partie
const partie = require('../src/partie');

module.exports = { name: 'clientReady', execute: client => partie.boot(client) };
