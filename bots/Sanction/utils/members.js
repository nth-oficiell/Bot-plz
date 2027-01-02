// Les membres d’un rôle (null : la liste du serveur n’a pas pu être chargée).
// Discord limite le chargement de tous les membres : on ne le redemande que s’il en manque.
async function membersOf(guild, roleId) {
  if (!(guild.members.cache.size >= guild.memberCount)) {
    try { await guild.members.fetch(); } catch { return null; }
  }
  const role = guild.roles.cache.get(roleId);
  return role ? [...role.members.values()] : [];
}

module.exports = { membersOf };
