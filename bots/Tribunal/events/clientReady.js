const boucle = require('../src/boucle');

module.exports = { name: 'clientReady', once: true, execute: (_ready, client) => boucle.lancer(client || _ready) };
