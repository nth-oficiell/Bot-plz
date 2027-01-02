// +dog : renomme un membre en « <pseudo> ( 🐕‍🦺 de <auteur> ) ».
// +undog : remet le pseudo d'avant.
// +dogrole : choisit les rôles autorisés à utiliser +dog et +undog (add/remove/clear/list).
// Réponses en containers sans couleur, avec les emojis du bot.
const { PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const store = require('./store');
const { card, V2 } = require('./ui');
const { hasPerm, isBotOwner, isBotBuyer, friendlyError } = require('./slash-core');

const KEY = 'dog';
const NONE = { parse: [] };
const ACTIONS = ['add', 'remove', 'clear', 'list'];
const USAGE = 'Utilisation : `+dogrole <add/remove/clear/list> [@rôle]`';
const CHIEN = '🐕‍🦺';
const SUFFIXE = new RegExp(`\\s*\\(\\s*${CHIEN} de [\\s\\S]*?\\)\\s*$`, 'u');
const MAX = 32; // limite Discord pour un pseudo

// Réglage par serveur : les rôles autorisés et les pseudos d'avant (pour +undog).
function conf(guildId) {
  const c = store.get(guildId, KEY, { roles: [], saved: {} });
  if (!Array.isArray(c.roles)) c.roles = [];
  if (!c.saved || typeof c.saved !== 'object') c.saved = {};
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

function refus(i) {
  return rolesOf(i.guild.id).length
    ? "Tu n'as pas un rôle autorisé à utiliser `+dog` et `+undog`."
    : "Aucun rôle n'est autorisé à utiliser `+dog`. Un administrateur peut les choisir avec `+dogrole add @rôle`.";
}

// Pseudo sans un ancien « ( 🐕‍🦺 de … ) ».
const base = (nom) => String(nom || '').replace(SUFFIXE, '').trim();

// « Paul ( 🐕‍🦺 de aymane ) », sans dépasser 32 caractères.
function chien(pseudo, auteur) {
  const couper = (s, n) => [...s].slice(0, n).join('');
  let qui = String(auteur || '').trim() || 'moi';
  while (qui && (` ( ${CHIEN} de ${qui} )`).length > MAX - 8) qui = couper(qui, [...qui].length - 1);
  const suffixe = ` ( ${CHIEN} de ${qui || 'moi'} )`;
  let nom = base(pseudo) || 'Membre';
  while (nom && (nom + suffixe).length > MAX) nom = couper(nom, [...nom].length - 1);
  return `${nom || 'Membre'}${suffixe}`;
}

// Vérifie la cible et les droits du bot et de l'auteur.
async function cibleDe(i, commande) {
  const { guild, member, user } = i;
  const target = i.options.getUser('membre');
  if (!target) return { error: `Utilisation : \`${commande} @membre\`` };
  const cible = await guild.members.fetch(target.id).catch(() => null);
  if (!cible) return { error: "Cette personne n'est pas sur le serveur." };
  if (target.bot || cible.user?.bot) return { error: 'Je ne peux pas renommer un bot.' };
  const me = guild.members.me;
  if (!me?.permissions?.has(P.ManageNicknames)) {
    return { error: "Il me manque la permission « Gérer les pseudos » sur ce serveur." };
  }
  // Discord refuse de renommer un membre placé au-dessus du bot.
  if (cible.id !== guild.ownerId && cible.roles.highest.position >= me.roles.highest.position) {
    return { error: "Je ne peux pas renommer ce membre : son rôle est au-dessus du mien." };
  }
  const owner = isOwnerLike(user) || user.id === guild.ownerId || !!member?.permissions?.has(P.Administrator);
  if (!owner && (cible.id === guild.ownerId || cible.roles.highest.position >= member.roles.highest.position)) {
    return { error: 'Ce membre a un rôle supérieur ou égal au tien.' };
  }
  return { target, cible };
}

async function rename(i) {
  const { guild, member, user } = i;
  if (!canUse(member, user, guild.id)) return say(i, '❌ Chien', refus(i), true);
  const r = await cibleDe(i, '+dog');
  if (r.error) return say(i, '❌ Chien', r.error, true);
  const { target, cible } = r;
  const auteur = String(member.displayName || user.username || '').trim() || 'moi';
  const nick = chien(cible.displayName || cible.nickname || target.username, auteur);
  const c = conf(guild.id);
  const actuel = cible.nickname ?? null;
  const dejaChien = typeof actuel === 'string' && SUFFIXE.test(actuel);
  const ancien = dejaChien ? (target.id in c.saved ? c.saved[target.id] : (base(actuel) || null)) : actuel;
  try {
    await cible.setNickname(nick, `${user.tag || user.username || 'Membre'} : +dog`);
  } catch (e) {
    return say(i, '❌ Chien', `Je n'ai pas pu renommer ce membre : ${friendlyError(e)}`, true);
  }
  c.saved[target.id] = ancien ?? null;
  store.save();
  return say(i, '🐶 Chien', `<@${target.id}> s'appelle maintenant **${nick}**.`);
}

async function undo(i) {
  const { guild, member, user } = i;
  if (!canUse(member, user, guild.id)) return say(i, '❌ Chien', refus(i), true);
  const r = await cibleDe(i, '+undog');
  if (r.error) return say(i, '❌ Chien', r.error, true);
  const { target, cible } = r;
  const c = conf(guild.id);
  const actuel = cible.nickname ?? null;
  const dejaChien = typeof actuel === 'string' && SUFFIXE.test(actuel);
  const connu = target.id in c.saved;
  if (!connu && !dejaChien) return say(i, '❌ Chien', "Ce membre n'a pas été renommé avec `+dog`.", true);
  const ancien = connu ? c.saved[target.id] : (base(actuel) || null);
  try {
    await cible.setNickname(ancien ?? null, `${user.tag || user.username || 'Membre'} : +undog`);
  } catch (e) {
    return say(i, '❌ Chien', `Je n'ai pas pu renommer ce membre : ${friendlyError(e)}`, true);
  }
  if (connu) { delete c.saved[target.id]; store.save(); }
  return say(i, '🐾 Chien', ancien
    ? `<@${target.id}> a retrouvé le pseudo **${ancien}**.`
    : `Le pseudo de <@${target.id}> a été retiré.`);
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
      ? `Rôles autorisés à utiliser \`+dog\` et \`+undog\` :\n${lines}\n\n-# Les administrateurs et les owners du bot peuvent toujours les utiliser.`
      : `Aucun rôle n'est autorisé à utiliser \`+dog\` et \`+undog\`.\nAjoute-en un avec \`+dogrole add @rôle\`.\n\n-# Les administrateurs et les owners du bot peuvent toujours les utiliser.`);
  }
  if (action === 'clear') {
    c.roles = [];
    store.save();
    return say(i, '✅ Rôles pour +dog', 'Tous les rôles sont retirés : seuls les administrateurs peuvent utiliser `+dog` et `+undog`.');
  }
  if (!role) return say(i, '❌ Rôles pour +dog', USAGE, true);
  if (action === 'add') {
    if (c.roles.includes(role.id)) return say(i, '📋 Rôles pour +dog', `**${role.name}** peut déjà utiliser \`+dog\` et \`+undog\`.`);
    c.roles.push(role.id);
    store.save();
    return say(i, '✅ Rôles pour +dog', `**${role.name}** peut maintenant utiliser \`+dog\` et \`+undog\`.`);
  }
  if (!c.roles.includes(role.id)) return say(i, '📋 Rôles pour +dog', `**${role.name}** ne peut pas utiliser \`+dog\` et \`+undog\`.`);
  c.roles = c.roles.filter((id) => id !== role.id);
  store.save();
  return say(i, '✅ Rôles pour +dog', `**${role.name}** ne peut plus utiliser \`+dog\` et \`+undog\`.`);
}

module.exports = { rename, undo, roles, canUse, chien, conf, rolesOf, KEY };
