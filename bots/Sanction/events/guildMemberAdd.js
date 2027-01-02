const { Events } = require('discord.js');
const invites = require('../utils/invites');
const { getDb } = require('../utils/db.js');

// Quitter le serveur et revenir ne lève pas un mute en cours.
async function remute(member) {
  const db = getDb();
  const mute = db.mutes?.[member.id];
  if (!mute || !db.muteRole || (mute.expiresAt && mute.expiresAt <= Date.now())) return;
  if (!member.guild.roles.cache.has(db.muteRole)) return;
  await member.roles.add(db.muteRole).catch(e => console.error('[sanction] mute à rendre :', e.message));
}

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    await remute(member);
    try {
      await invites.onMemberAdd(member);
    } catch (e) {
      console.error('[sanction] invitation (arrivee) :', e.message);
    }
  }
};
