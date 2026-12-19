const { Events } = require('discord.js');
const soutien = require('../src/soutien');
const invites = require('../src/invites');
const tempbans = require('../src/tempbans');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`[Gestion V4] Connecté en tant que ${client.user?.tag || 'bot'}`);
    try { soutien.start(client); } catch (e) { console.error('[soutien]', e); }
    try { invites.start(client); } catch (e) { console.error('[invites]', e); }
    try { tempbans.restore(client); } catch (e) { console.error('[tempbans]', e); }
  }
};
