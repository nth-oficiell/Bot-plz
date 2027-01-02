const store = require('./store');
const { fiche } = require('./kit');
const { td, V2, ContainerBuilder } = require('./ui');

const KEY = 'ghostping';
const DELETE_AFTER_MS = 5000;
const NO_MENTIONS = { parse: [] };

const channels = (guildId) => store.peek(guildId, KEY)?.channels || [];
function setChannels(guildId, list) {
  store.set(guildId, KEY, { channels: list });
}

function resolveChannel(message, arg) {
  if (!arg) return message.channel;
  const id = arg.match(/^<#(\d+)>$/)?.[1] || (/^\d{17,20}$/.test(arg) ? arg : null);
  return id ? message.guild.channels.cache.get(id) || null : null;
}

function renderList(guild) {
  const list = channels(guild.id).filter((id) => guild.channels.cache.has(id));
  return fiche({
    title: 'Salons ghostping', sub: 'Un nouveau membre y est mentionné quelques secondes.',
    parts: [list.length ? list.slice(0, 50).map((id) => `<#${id}>`).join('\n') : '*aucun salon*', list.length > 50 && `-# ${list.length - 50} de plus.`],
    foot: require('./owner').withPrefix('`+ghostping add #salon` pour en ajouter un, `+ghostping remove #salon` pour l’enlever.', guild.id),
  });
}

async function onCommand(message, args) {
  const reply = (content) => message.channel.send({ components: [new ContainerBuilder().addTextDisplayComponents(td(require('./owner').withPrefix(content, message.guild.id)))], flags: V2, allowedMentions: NO_MENTIONS }).catch((e) => console.error(e));
  const sub = (args[0] || 'list').toLowerCase();
  const list = channels(message.guild.id);

  if (sub === 'list') return message.channel.send(renderList(message.guild)).catch((e) => console.error(e));

  if (sub === 'clear') {
    setChannels(message.guild.id, []);
    return reply('Tous les salons ghostping ont été supprimés');
  }

  if (sub === 'add' || sub === 'remove') {
    const channel = resolveChannel(message, args[1]);
    if (!channel || !channel.isTextBased()) return reply('Salon invalide. Utilisation : `+ghostping <add/remove/list/clear> #salon`');
    if (sub === 'add') {
      if (list.includes(channel.id)) return reply(`Le salon <#${channel.id}> est déjà dans la liste des salons ghostping`);
      setChannels(message.guild.id, [...list, channel.id]);
      return reply(`Le salon <#${channel.id}> a été ajouté à la liste des salons ghostping`);
    }
    if (!list.includes(channel.id)) return reply(`Le salon <#${channel.id}> n'est pas dans la liste des salons ghostping`);
    setChannels(message.guild.id, list.filter((id) => id !== channel.id));
    return reply(`Le salon <#${channel.id}> a été retiré des salons ghostping`);
  }

  return reply('Utilisation : `+ghostping <add/remove/list/clear> #salon`');
}

async function onJoin(member) {
  if (member.user.bot) return;
  for (const id of channels(member.guild.id)) {
    const ch = member.guild.channels.cache.get(id);
    if (!ch?.isTextBased()) continue;
    const sent = await ch.send({ content: `<@${member.id}>`, allowedMentions: { parse: [], users: [member.id] } })
      .catch((e) => { console.error(`[ghostping] envoi impossible dans ${id} : ${e.message}`); return null; });
    if (sent) setTimeout(() => sent.delete().catch(() => {}), DELETE_AFTER_MS);
  }
}

module.exports = { onCommand, onJoin, channels, setChannels, renderList };
