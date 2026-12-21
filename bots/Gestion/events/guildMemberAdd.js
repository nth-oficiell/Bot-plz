module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    const safe = async (label, fn) => {
      try { return await fn(); } catch (e) { console.error(`[${label}]`, e); return false; }
    };
    await safe('invites', () => require('../src/invites').onJoin(member));
    if (await safe('blacklist', () => require('../src/owner').enforceBlacklist(member))) return;
    if (await safe('antiraid', () => require('../src/antiraid').onJoin(member))) return;
    await safe('autorole', () => require('../src/autorole').onJoin(member));
    await safe('soutien', () => require('../src/soutien').checkMember(member));
    await safe('ghostping', () => require('../src/ghostping').onJoin(member));
    await safe('joinsettings', () => require('../src/joinsettings').onJoin(member));
  },
};
