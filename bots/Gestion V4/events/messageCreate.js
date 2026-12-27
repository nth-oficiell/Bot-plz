const { PermissionFlagsBits: P } = require('discord.js');
const automod = require('../src/automod');
const antiraid = require('../src/antiraid');
const aliases = require('../src/aliases');
const prefix = require('../src/prefix');
const settings = require('../src/settings');
const autoresponder = require('../src/autoresponder');
const sticky = require('../src/sticky');
const afk = require('../src/afk');
const tickets = require('../src/tickets');
const ticketrun = require('../src/ticketrun');
const op = require('../src/op');
const salonsroles = require('../src/salonsroles');
const levels = require('../src/levels');
const community = require('../src/community');
const honeypot = require('../src/honeypot');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    if (message.guild && message.author?.id === community.DISBOARD_ID) {
      try { community.onMessage(message); } catch (e) { console.error('[bump]', e); }
      return;
    }
    if (!message.guild || message.author?.bot) return;
    if (await op.handleMessage(message)) return;
    // Salon piège : ne fire que si le honeypot est activé et que le message est dans le salon piège.
    honeypot.onMessage(message).catch((e) => console.error('[honeypot]', e));
    try {
      if (await antiraid.onMessage(message)) return;
    } catch (e) { console.error('[antiraid]', e); }
    try {
      if (await automod.onMessage(message)) return;
    } catch (e) { console.error('[automod]', e); }
    try {
      if (await salonsroles.onMessage(message)) return;
    } catch (e) { console.error('[salonsroles]', e); }
    try {
      if (await ticketrun.onMessage(message)) return;
    } catch (e) { console.error('[ticket]', e); }

    let ticketHandled = false;
    try {
      const matched = prefix.findPrefix(message.content || '', settings.getPrefix(message.guild.id), message.client);
      if (matched) {
        const raw = message.content.slice(matched.length).trim();
        const parts = raw.split(/\s+/);
        const rawCmd = (parts[0] || '').toLowerCase();
        const cmd = aliases.resolve(rawCmd);
        if (aliases.known().has(cmd) && typeof message.client?.commandGate === 'function' && !(await message.client.commandGate(message, cmd))) return;
        if (cmd === 'ticket' || cmd === 'tickets') {
          const allowed = !!message.member?.permissions?.has(P.Administrator) || !!message.member?.permissions?.has(P.ManageChannels);
          if (allowed) {
            await tickets.open(message);
            ticketHandled = true;
          }
        } else if (rawCmd) {
          ticketHandled = await ticketrun.onCommand(message, cmd, parts.slice(1));
        }
      }
    } catch (e) { console.error('[ticket]', e); }
    if (ticketHandled) return;

    let handled = false;
    try {
      handled = await prefix.dispatch(message);
    } catch (e) { console.error('[prefix]', e); }
    if (!handled) {
      try { await autoresponder.onMessage(message); } catch (e) { console.error('[autoresponder]', e); }
      try { await afk.onMessage(message); } catch (e) { console.error('[afk]', e); }
      try { await levels.onMessage(message); } catch (e) { console.error('[levels]', e); }
    }
    try { sticky.onMessage(message); } catch (e) { console.error('[sticky]', e); }
  }
};
