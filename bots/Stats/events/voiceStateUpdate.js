const tracker = require('../src/tracker');

// Sessions vocales : début et fin, pour les records et l'activité récente.
module.exports = { name: 'voiceStateUpdate', execute: (oldS, newS) => tracker.onVoice(oldS, newS) };
