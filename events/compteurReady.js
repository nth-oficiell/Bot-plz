const { Events } = require('discord.js');
const compteur = require('../utils/compteur');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute: (c, client) => compteur.start(client)
};
