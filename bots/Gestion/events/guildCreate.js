const owner = require('../src/owner');
const owners = require('../src/owners');
const botconfig = require('../src/botconfig');

const TYPE_BOT_ADD = 28;

// Cherche qui vient d'ajouter le bot (journal d'audit, quelques essais).
async function findInviter(guild) {
  const me = guild.client?.user?.id;
  for (let n = 0; n < 3; n++) {
    try {
      const logs = await guild.fetchAuditLogs({ type: TYPE_BOT_ADD, limit: 5 });
      const now = Date.now();
      const entry = logs.entries.find((e) => e.targetId === me && now - e.createdTimestamp < 60000) || logs.entries.first();
      if (entry?.executor) return entry.executor;
    } catch {}
    await new Promise((r) => setTimeout(r, 700));
  }
  return null;
}

// Seul l'owner principal du bot peut ajouter le bot sur un serveur.
async function allowed(guild, sub) {
  const primary = owners.primary() || (botconfig.get().ownerId ? String(botconfig.get().ownerId) : null) || (sub?.ownerId ? String(sub.ownerId) : null);
  if (!primary) return true;
  const inviter = await findInviter(guild);
  if (inviter) return inviter.id === primary;
  return guild.ownerId === primary;
}

module.exports = {
  name: 'guildCreate',
  async execute(guild, client, sub) {
    require('../src/invites').cacheGuild(guild).catch((e) => console.error('[invites]', e));
    if (!(await allowed(guild, sub))) {
      console.log(`[guildCreate] ajout non autorisé sur ${guild.name} (${guild.id}) : je quitte.`);
      await guild.leave().catch(() => {});
      return;
    }
    try { await owner.onGuildCreate(guild); } catch (e) { console.error('[guildCreate]', e); }
  },
};
