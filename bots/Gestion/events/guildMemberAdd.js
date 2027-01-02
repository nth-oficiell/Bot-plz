module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    require('../src/morelogs').join(member);
    const safe = async (label, fn) => {
      try { return await fn(); } catch (e) { console.error(`[${label}]`, e); return false; }
    };
    if (await safe('blacklist', () => require('../src/owner').enforceBlacklist(member))) return;
    // En premier : le message de bienvenue ne doit pas attendre les autres modules (invitations, rôles...)
    await safe('joinsettings', () => require('../src/joinsettings').onJoin(member));
    await safe('invites', () => require('../src/invites').onJoin(member));
    if (!(await safe('prison', () => require('../src/prison').onJoin(member)))) {
      await safe('autorole', () => require('../src/autorole').onJoin(member));
      await safe('salonsroles', () => require('../src/salonsroles').onJoin(member));
      await safe('soutien', () => require('../src/soutien').checkMember(member));
    }
    await safe('raidmode', () => require('../src/staff').onJoin(member));
    await safe('ghostping', () => require('../src/ghostping').onJoin(member));
  },
};
