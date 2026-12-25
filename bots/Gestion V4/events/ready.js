const { Events } = require('discord.js');
const soutien = require('../src/soutien');
const invites = require('../src/invites');
const tempbans = require('../src/tempbans');
const giveaway = require('../src/giveaway');
const compteur = require('../src/compteur');
const tempvoice = require('../src/tempvoice');
const salonsroles = require('../src/salonsroles');
const reminders = require('../src/reminders');
const community = require('../src/community');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`[Gestion V4] Connecté en tant que ${client.user?.tag || 'bot'}`);
    try { await require('../src/appemojis').install(client); } catch (e) { console.error('[emojis]', e); }
    try { soutien.start(client); } catch (e) { console.error('[soutien]', e); }
    try { invites.start(client); } catch (e) { console.error('[invites]', e); }
    try { tempbans.restore(client); } catch (e) { console.error('[tempbans]', e); }
    try { giveaway.start(client); } catch (e) { console.error('[giveaway]', e); }
    try { compteur.start(client); } catch (e) { console.error('[compteur]', e); }
    try { await tempvoice.sweep(client); } catch (e) { console.error('[tempvoice]', e); }
    try { salonsroles.start(client); } catch (e) { console.error('[salonsroles]', e); }
    try { reminders.start(client); } catch (e) { console.error('[rappels]', e); }
    try { community.start(client); } catch (e) { console.error('[communauté]', e); }
  }
};
