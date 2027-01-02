const { P, fail, respond, hasModAccess, isBotOwner, isBotBuyer, requireTarget, parseDuration, fmtDuration } = require('../slash-core');
const logs = require('../logs');
const tempmutes = require('../tempmutes');

const defs = {};
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const say = (i, body) => respond(i, { body, ephemeral: false });
const userOpt = (o, desc = 'Membre concerné') => o.setName('membre').setDescription(desc).setRequired(true);
const reasonOpt = o => o.setName('raison').setDescription('Raison').setMaxLength(400);

// Le modérateur ne peut pas agir sur un membre de rang supérieur ou égal
function checkHierarchy(i, member) {
  if (isBotOwner(i.user) || isBotBuyer(i.user) || i.user.id === i.guild.ownerId) return;
  if (member.roles.highest.position >= i.member.roles.highest.position) {
    throw new Error('Ce membre a un rôle supérieur ou égal au tien.');
  }
}

// tempmute : rendre muet un membre (rôle muet) pendant une durée, puis retirer le rôle
defs.tempmute = {
  name: 'tempmute',
  description: 'Rendre muet un membre pendant une durée (rôle muet)',
  category: 'moderation',
  perms: P.ModerateMembers,
  options: b => b
    .addUserOption(o => userOpt(o, 'Membre à rendre muet'))
    .addStringOption(o => o.setName('duree').setDescription('Durée (ex: 10m, 2h, 1j)').setRequired(true))
    .addStringOption(reasonOpt),
  execute: async i => {
    if (!hasModAccess(i.member, i.user, i.guildId, [P.ModerateMembers])) return deny(i);
    const role = tempmutes.findMuteRole(i.guild);
    if (!role) return fail(i, `Ce serveur ne possède pas de rôle muet. Utilise \`${require('../owner').guildPrefix(i.guildId)}muterole\`.`);
    const user = i.options.getUser('membre');
    const raw = (i.options.getString('duree') || '').trim();
    const ms = parseDuration(raw);
    if (!ms || ms < 60000) return fail(i, 'Durée invalide. Exemples : `10m`, `2h`, `1j` (minimum 1 minute).');
    if (ms > 28 * 86400000) return fail(i, "La durée maximale d'un tempmute est de 28 jours.");
    const member = await requireTarget(i, user);
    checkHierarchy(i, member);
    if (member.roles.cache.has(role.id)) return fail(i, 'Ce membre est déjà muet.');
    const reason = (i.options.getString('raison') || '').trim() || 'Aucune raison';
    await member.roles.add(role, `${i.user.tag} : ${reason}`);
    tempmutes.schedule(i.client, i.guildId, user.id, Date.now() + ms, role.id, reason);
    await say(i, `${user} a été mute pour ${fmtDuration(ms)}`);
    await logs.record(i.guild, { type: 'tempmute', userId: user.id, moderatorId: i.user.id, reason: `${reason} (${fmtDuration(ms)})` });
  }
};

module.exports = defs;
