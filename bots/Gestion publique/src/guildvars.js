// Variables serveur utilisables dans les messages de bienvenue
function format(text, guild) {
  const members = [...guild.members.cache.values()];
  const voice = [...guild.voiceStates.cache.values()].filter((v) => v.channelId);
  const online = members.filter((m) => m.presence && m.presence.status !== 'offline').length;
  const bots = members.filter((m) => m.user.bot).length;
  const client = guild.client;
  const map = {
    'guild.name': guild.name,
    'guild.id': guild.id,
    'guild.createdat': new Date(guild.createdTimestamp || 0).toLocaleDateString('fr-FR'),
    'guild.createddate': new Date(guild.createdTimestamp || 0).toLocaleString('fr-FR'),
    'bot.channels': client.channels?.cache.size || 0,
    'bot.roles': client.guilds.cache.reduce((n, g) => n + (g.roles?.cache.size || 0), 0),
    'bot.emojis': client.emojis?.cache.size || 0,
    'guild.members': guild.memberCount,
    'guild.bots': bots,
    'guild.human': guild.memberCount - bots,
    'guild.online': online,
    'guild.offline': Math.max(0, guild.memberCount - online),
    'guild.boost': guild.premiumSubscriptionCount || 0,
    'guild.channels': guild.channels.cache.filter((c) => !c.isThread()).size,
    'guild.roles': guild.roles.cache.size - 1,
    'guild.voice': voice.length,
    'guild.stream': voice.filter((v) => v.streaming).length,
    'guild.cam': voice.filter((v) => v.selfVideo).length,
    'guild.mute': voice.filter((v) => v.mute).length,
    'guild.deaf': voice.filter((v) => v.deaf).length,
    'guild.unmute': voice.filter((v) => !v.mute).length,
    'bot.guilds': client.guilds.cache.size,
    'bot.users': client.guilds.cache.reduce((n, g) => n + g.memberCount, 0),
  };
  const random = text.replace(/\(random\.(\d{1,9})\)/gi, (m, n) => String(1 + Math.floor(Math.random() * Math.max(1, Number(n)))));
  return random.replace(/\(([a-z.]+)(?:-(\d{17,20}))?\)/gi, (m, key, id) => {
    const k = key.toLowerCase();
    if (id) return k === 'guild.members' ? String(members.filter((x) => x.roles.cache.has(id)).length) : m;
    return k in map ? String(map[k]) : m;
  });
}

module.exports = { format };
