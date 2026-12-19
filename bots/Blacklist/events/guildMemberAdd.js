module.exports = {
  name: 'guildMemberAdd',
  async execute(member, client) {
    if (client.db?.[member.id]) member.ban({ reason: client.db[member.id].reason }).catch(() => {});
  },
};
