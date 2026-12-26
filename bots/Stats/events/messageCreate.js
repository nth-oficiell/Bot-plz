const { Events } = require('discord.js');
const tracker = require('../src/tracker');
const views = require('../src/views');
const botconfig = require('../src/botconfig');

const ALIASES = { u: 'u', user: 'u', stats: 'u', t: 't', serveur: 't', server: 't', help: 'help', aide: 'help' };

module.exports = {
  name: Events.MessageCreate,
  async execute(message, client) {
    if (!message.guild || message.author.bot) return;
    tracker.onMessage(message);
    const prefix = botconfig.prefix();
    if (!message.content.toLowerCase().startsWith(prefix.toLowerCase())) return;
    const args = message.content.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
    const cmd = ALIASES[(args.shift() || '').toLowerCase()];
    if (!cmd) return;
    if (client.commandGate && !(await client.commandGate(message, { u: 'stats', t: 'serveur', help: 'help' }[cmd]))) return;
    const send = p => message.channel.send(p).catch(e => console.error('[stats] envoi', e.message));
    if (cmd === 'help') return send(views.help(prefix));
    if (cmd === 't') { message.channel.sendTyping().catch(() => {}); return send(await views.guild(message.guild, 'g', message.author.id)); }
    const id = args[0]?.match(/^<@!?(\d{17,20})>$|^(\d{17,20})$/);
    const member = id ? await message.guild.members.fetch(id[1] || id[2]).catch(() => null) : message.member;
    if (!member) return send(views.note('Ce membre ne fait pas partie du serveur.'));
    message.channel.sendTyping().catch(() => {});
    return send(await views.user(member, 'g', message.author.id));
  },
};
