const store = require('./store');
const { replaceVars } = require('./joinsettings');
const { td, V2, ContainerBuilder } = require('./ui');

const KEY = 'leave';
const DEFAULTS = { enabled: false, channelId: null, message: '(user.displayname) a quitté le serveur.' };

async function onLeave(member) {
  if (!member?.guild) return;
  const cfg = store.peek(member.guild.id, KEY);
  if (!cfg?.enabled || !cfg.channelId) return;
  const ch = member.guild.channels.cache.get(cfg.channelId) || await member.guild.channels.fetch(cfg.channelId).catch(() => null);
  if (!ch?.isTextBased()) return;
  const content = replaceVars(cfg.message || DEFAULTS.message, member, ch);
  const c = new ContainerBuilder().setAccentColor(0x6366F1).addTextDisplayComponents(td(content.slice(0, 2000)));
  await ch.send({ components: [c], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
}

module.exports = { KEY, DEFAULTS, onLeave };
