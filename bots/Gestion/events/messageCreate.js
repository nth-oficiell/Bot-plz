const { onMessage } = require('../src/container');
const automod = require('../src/automod');
const antiraid = require('../src/antiraid');
const op = require('../src/op');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    try { require('../src/roleperso').onMessage(message); } catch (e) { console.error('[roleperso]', e); }
    try { require('../src/msgstats').onMessage(message); } catch (e) { console.error('[msgstats]', e); }
    require('../src/autoreact').onMessage(message).catch(e => console.error('[autoreact]', e));
    if (await op.handleMessage(message)) return;
    // « @bot prefix & » : même chose que +prefix & (préfixe de ce serveur), réservé au staff du bot comme +prefix.
    const pm = message.client.user && new RegExp(`^<@!?${message.client.user.id}>\\s*(?:prefix|préfixe|prefixe)(?:\\s+(\\S+))?\\s*$`, 'i').exec(message.content || '');
    if (pm && message.guild) {
      const owner = require('../src/owner');
      if (!pm[1]) { const { card, V2 } = require('../src/ui'); return message.channel.send({ components: [card(null, [`Le préfixe ici est \`${owner.guildPrefix(message.guild.id)}\`.`])], flags: V2, allowedMentions: { parse: [] } }).catch(() => {}); }
      return owner.run(message, 'prefix', [pm[1]]);
    }
    try {
      if (await antiraid.onMessage(message)) return;
    } catch (e) { console.error('[antiraid]', e); }
    try {
      if (await automod.onMessage(message)) return;
    } catch (e) { console.error('[automod]', e); }
    try {
      if (await require('../src/salonsroles').onMessage(message)) return;
    } catch (e) { console.error('[salons]', e); }
    try {
      if (await require('../src/communaute').onMessage(message)) return;
    } catch (e) { console.error('[communaute]', e); }
    try { await onMessage(message); } catch (e) { console.error(e); }
    try { await require('../src/communaute').afterCommands(message); } catch (e) { console.error('[autoreply]', e); }
  },
};
