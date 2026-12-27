const { P, fail, hasPerm, roleAbove } = require('../slash-core');
const invites = require('../invites');

const defs = {};
const manage = (i) => hasPerm(i.member, i.user, [P.ManageGuild]);
const deny = (i) => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const say = (i, title, body) => i.reply(invites.box(title, body));
const member = (b, required) => b.addUserOption((o) => o.setName('membre').setDescription('Membre ou ID').setRequired(required));
const amount = (b, name) => b.addIntegerOption((o) => o.setName(name).setDescription('Nombre').setRequired(true).setMinValue(1));

function add(name, description, execute, options, perms) {
  defs[name] = { name, description, category: 'invites', perms, options, execute };
}

function bonus(name, option, sign, description) {
  add(name, description, async (i) => {
    if (!manage(i)) return deny(i);
    const user = i.options.getUser('membre');
    const n = i.options.getInteger(option);
    if (n < 1) return fail(i, 'Le nombre doit être supérieur à 0.');
    invites.addBonus(i.guildId, user.id, sign * n);
    return say(i, 'Invitations bonus', `**${n}** invites bonus ${sign > 0 ? 'ajoutées à' : 'retirées à'} <@${user.id}>\n${invites.line(invites.stats(i.guildId, user.id))}`);
  }, (b) => { member(b, true); amount(b, option); }, P.ManageGuild);
}

bonus('addinvites', 'nombre', 1, 'Ajoute des invites bonus à un membre');
bonus('removeinvite', 'invites', -1, 'Retire des invites bonus à un membre');

add('clearinvites', "Réinitialise les invitations d'un membre ou de tous les membres", async (i) => {
  if (!manage(i)) return deny(i);
  const raw = i.options.getString('cible').trim();
  const all = raw.toLowerCase() === 'all';
  const id = all ? null : raw.match(/^(?:<@!?)?(\d{17,20})>?$/)?.[1];
  if (!all && !id) return fail(i, 'Indique un membre, un ID ou `all`.');
  invites.clear(i.guildId, id);
  return say(i, 'Invitations réinitialisées', all ? 'Les invitations de **tous les membres** ont été réinitialisées.' : `Les invitations de <@${id}> ont été réinitialisées.`);
}, (b) => b.addStringOption((o) => o.setName('cible').setDescription('@membre, ID ou all').setRequired(true)), P.ManageGuild);

add('invited', 'Affiche la liste des membres invités par un utilisateur', async (i) => {
  const user = i.options.getUser('membre') || i.user;
  return i.reply(await invites.list(i.guild, 'invited', 0, i.user.id, user.id));
}, (b) => member(b, false));

add('inviter', 'Affiche quel utilisateur a invité un membre', async (i) => {
  const user = i.options.getUser('membre') || i.user;
  const entry = invites.data(i.guildId).members[user.id];
  const who = entry?.inviter ? `📨 <@${entry.inviter}> a invité <@${user.id}>`
    : entry?.vanity ? `<@${user.id}> a rejoint avec le lien personnalisé du serveur`
      : `Aucun inviteur connu pour <@${user.id}>`;
  const present = !!(await i.guild.members.fetch(user.id).catch(() => null));
  return i.reply(invites.box(`Inviteur de ${user.username}`,
    `${who}\n\n**Informations sur** <@${user.id}>\n> **Statut :** ${present ? 'présent' : 'parti'}\n> **Rejoint :** ${entry?.rejoin ? 'oui' : 'non'}\n-# <t:${Math.floor(Date.now() / 1000)}:f>`,
    { thumb: user.displayAvatarURL({ size: 256 }) }));
}, (b) => member(b, false));

add('invites', "Affiche le nombre d'invite d'un membre", async (i) => {
  const user = i.options.getUser('membre') || i.user;
  return i.reply(invites.box(`Invitations de ${user.username}`, invites.line(invites.stats(i.guildId, user.id)), { thumb: user.displayAvatarURL({ size: 256 }) }));
}, (b) => member(b, false));

add('lockinvite', 'Permet de verrouiller ou déverrouiller les invitations du serveur', async (i) => {
  if (!manage(i)) return deny(i);
  const lock = !i.guild.features.includes('INVITES_DISABLED');
  await i.guild.disableInvites(lock);
  return say(i, lock ? '🔒 Invitations verrouillées' : '🔓 Invitations déverrouillées',
    lock ? 'Les invitations du serveur sont désormais en pause.' : 'Les invitations du serveur sont de nouveau actives.');
}, undefined, P.ManageGuild);

add('topinvites', 'Leaderboard des invitations du serveur', async (i) => i.reply(await invites.list(i.guild, 'top', 0, i.user.id)));

defs.recompenses = {
  name: 'recompenses',
  description: 'Rôles gagnés en invitant des membres',
  category: 'invites',
  options: b => b.addStringOption(o => o.setName('action').setDescription('Que faire').setRequired(true).addChoices({ name: 'voir', value: 'voir' }, { name: 'ajouter', value: 'ajouter' }, { name: 'retirer', value: 'retirer' }))
    .addIntegerOption(o => o.setName('invitations').setDescription('Nombre d’invitations').setMinValue(1)).addRoleOption(o => o.setName('role').setDescription('Rôle à donner')),
  execute: async i => {
    const d = invites.data(i.guildId); d.rewards ||= [];
    const a = i.options.getString('action'), n = i.options.getInteger('invitations'), role = i.options.getRole('role');
    const { ContainerBuilder, TextDisplayBuilder, MessageFlags } = require('discord.js');
    const { card } = require('../ui');
    const say = (t, eph) => i.reply({ components: [card(eph ? 0xED4245 : 0x5865F2, t.split('\n'))], flags: MessageFlags.IsComponentsV2 | (eph ? MessageFlags.Ephemeral : 0), allowedMentions: { parse: [] } });
    if (a !== 'voir') {
      if (!manage(i)) return deny(i);
      if (a === 'ajouter') {
        if (!n || !role) return say('Donne le nombre et le rôle : `+recompenses ajouter 5 @rôle`.', true);
        if (role.managed || role.position >= i.guild.members.me.roles.highest.position) return say('Je ne peux pas donner ce rôle (il est au-dessus du mien).', true);
        if (roleAbove(i, role)) return say('Ce rôle est au-dessus ou égal à ton rôle le plus haut.', true);
        d.rewards = d.rewards.filter(r => r.n !== n).concat({ n, role: role.id }).slice(0, 20);
      } else d.rewards = d.rewards.filter(r => (n ? r.n !== n : true) && (role ? r.role !== role.id : true) && (n || role));
      require('../store').save();
    }
    const list = d.rewards.slice().sort((x, y) => x.n - y.n);
    return say(`## Récompenses d’invitations\n${list.length ? list.map(r => `**${r.n}** invitation${r.n > 1 ? 's' : ''} : <@&${r.role}>`).join('\n') : 'Aucune récompense pour l’instant.'}\n-\n-# Admins : \`+recompenses ajouter 5 @rôle\`, \`+recompenses retirer 5\``);
  }
};

module.exports = defs;
