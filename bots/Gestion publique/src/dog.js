// +dog : renomme un membre en « chien de <pseudo de l'auteur> ».
// +dogrole : choisit les rôles autorisés à utiliser +dog (add/remove/clear/list).
// Réponses en containers sans couleur, avec les emojis du bot.
const { PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const store = require('./store');
const { card, V2 } = require('./ui');
const { hasPerm, isBotOwner, isBotBuyer, friendlyError } = require('./slash-core');

const KEY = 'dog';
const NONE = { parse: [] };
const ACTIONS = ['add', 'remove', 'clear', 'list'];
const USAGE = 'Utilisation : `+dogrole <add/remove/clear/list> [@rôle]`';

// Réglage par serveur : les rôles autorisés à utiliser +dog.
function conf(guildId) {
  const c = store.get(guildId, KEY, { roles: [] });
  if (!Array.isArray(c.roles)) c.roles = [];
  return c;
}
const rolesOf = (guildId) => {
  const c = store.peek(guildId, KEY);
  return Array.isArray(c?.roles) ? c.roles : [];
};

// Un container sans couleur ; le titre commence par un emoji du bot.
function say(i, title, body, ephemeral = false) {
  return i.reply({
    components: [card(null, [`## ${title}`, body].filter(Boolean))],
    flags: V2 | (ephemeral ? MessageFlags.Ephemeral : 0),
    allowedMentions: NONE,
  });
}

const isOwnerLike = (user) =>
  isBotOwner(user) || isBotBuyer(user) || require('./permctx').isBypass();

function canUse(member, user, guildId) {
  if (isOwnerLike(user)) return true;
  if (!member) return false;
  if (member.permissions?.has(P.Administrator)) return true;
  if (member.guild?.ownerId && member.guild.ownerId === user.id) return true;
  return rolesOf(guildId).some((id) => member.roles?.cache?.has(id));
}

async function rename(i) {
  const { guild, member, user } = i;
  if (!canUse(member, user, guild.id)) {
    const why = rolesOf(guild.id).length
      ? "Tu n'as pas un rôle autorisé à utiliser `+dog`."
      : "Aucun rôle n'est autorisé à utiliser `+dog`. Un administrateur peut les choisir avec `+dogrole add @rôle`.";
    return say(i, '❌ Chien', why, true);
  }
  const target = i.options.getUser('membre');
  if (!target) return say(i, '❌ Chien', 'Utilisation : `+dog @membre`', true);
  const cible = await guild.members.fetch(target.id).catch(() => null);
  if (!cible) return say(i, '❌ Chien', "Cette personne n'est pas sur le serveur.", true);
  if (target.bot || cible.user?.bot) return say(i, '❌ Chien', 'Je ne peux pas renommer un bot.', true);
  const me = guild.members.me;
  if (!me?.permissions?.has(P.ManageNicknames)) {
    return say(i, '❌ Chien', "Il me manque la permission « Gérer les pseudos » sur ce serveur.", true);
  }
  // Discord refuse de renommer un membre placé au-dessus du bot.
  if (cible.id !== guild.ownerId && cible.roles.highest.position >= me.roles.highest.position) {
    return say(i, '❌ Chien', "Je ne peux pas renommer ce membre : son rôle est au-dessus du mien.", true);
  }
  const owner = isOwnerLike(user) || user.id === guild.ownerId || !!member?.permissions?.has(P.Administrator);
  if (!owner && (cible.id === guild.ownerId || cible.roles.highest.position >= member.roles.highest.position)) {
    return say(i, '❌ Chien', 'Ce membre a un rôle supérieur ou égal au tien.', true);
  }
  const auteur = String(member.displayName || user.username || '').trim().slice(0, 23) || 'moi';
  const nick = `chien de ${auteur}`;
  try {
    await cible.setNickname(nick, `${user.tag || user.username || 'Membre'} : +dog`);
  } catch (e) {
    return say(i, '❌ Chien', `Je n'ai pas pu renommer ce membre : ${friendlyError(e)}`, true);
  }
  return say(i, '👤 Chien', `<@${target.id}> s'appelle maintenant **${nick}**.`);
}

async function roles(i) {
  const { member, user, guild } = i;
  if (!hasPerm(member, user, [P.ManageRoles])) {
    return say(i, '❌ Rôles pour +dog', "Il faut la permission « Gérer les rôles » pour régler cette commande.", true);
  }
  const raw = String(i.options.getString('action') || '').trim().toLowerCase();
  const role = i.options.getRole('role') || null;
  const action = raw || (role ? 'add' : 'list');
  if (!ACTIONS.includes(action)) return say(i, '❌ Rôles pour +dog', USAGE, true);
  const c = conf(guild.id);
  if (action === 'list') {
    const lines = c.roles.map((id) => `<@&${id}>`).join('\n');
    return say(i, '📋 Rôles pour +dog', lines
      ? `Rôles autorisés à utiliser \`+dog\` :\n${lines}\n\n-# Les administrateurs et les owners du bot peuvent toujours l'utiliser.`
      : `Aucun rôle n'est autorisé à utiliser \`+dog\`.\nAjoute-en un avec \`+dogrole add @rôle\`.\n\n-# Les administrateurs et les owners du bot peuvent toujours l'utiliser.`);
  }
  if (action === 'clear') {
    c.roles = [];
    store.save();
    return say(i, '✅ Rôles pour +dog', 'Tous les rôles sont retirés : seuls les administrateurs peuvent utiliser `+dog`.');
  }
  if (!role) return say(i, '❌ Rôles pour +dog', USAGE, true);
  if (action === 'add') {
    if (c.roles.includes(role.id)) return say(i, '📋 Rôles pour +dog', `**${role.name}** peut déjà utiliser \`+dog\`.`);
    c.roles.push(role.id);
    store.save();
    return say(i, '✅ Rôles pour +dog', `**${role.name}** peut maintenant utiliser \`+dog\`.`);
  }
  if (!c.roles.includes(role.id)) return say(i, '📋 Rôles pour +dog', `**${role.name}** ne peut pas utiliser \`+dog\`.`);
  c.roles = c.roles.filter((id) => id !== role.id);
  store.save();
  return say(i, '✅ Rôles pour +dog', `**${role.name}** ne peut plus utiliser \`+dog\`.`);
}

module.exports = { rename, roles, canUse, conf, rolesOf, KEY };
