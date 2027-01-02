// Message privé au propriétaire d'un bot quand il arrive sur un serveur, avec les permissions qui lui manquent.
// Gestion et Gestion publique ont le leur (src/owner.js).
const { ContainerBuilder, MessageFlags, PermissionFlagsBits: P, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const botowners = require('./botowners');

const LABELS = {
  Administrator: ['Administrateur', 'recopier et recréer tout le serveur'],
  ManageRoles: ['Gérer les rôles', 'donner ou retirer un rôle'],
  ManageChannels: ['Gérer les salons', 'créer, renommer et verrouiller des salons'],
  ManageMessages: ['Gérer les messages', 'supprimer des messages'],
  BanMembers: ['Bannir des membres', 'bannir et débannir'],
  KickMembers: ['Expulser des membres', 'expulser'],
  ModerateMembers: ['Exclure temporairement des membres', 'mute'],
  ManageGuild: ['Gérer le serveur', 'suivre les invitations'],
  ManageWebhooks: ['Gérer les webhooks', 'arrêter les webhooks indésirables'],
  ViewAuditLog: ['Voir les logs du serveur', 'savoir qui a fait quoi'],
  MoveMembers: ['Déplacer des membres', 'déplacer et déconnecter en vocal'],
  MuteMembers: ['Rendre les membres muets', 'mute en vocal'],
  ManageNicknames: ['Gérer les pseudos', 'changer un pseudo'],
  Connect: ['Se connecter', 'entrer dans un salon vocal'],
  Speak: ['Parler', 'jouer la musique'],
  AttachFiles: ['Joindre des fichiers', 'envoyer des images'],
  AddReactions: ['Ajouter des réactions', 'réagir aux messages'],
  CreateInstantInvite: ['Créer une invitation', 'rajouter les membres sauvegardés'],
};
// Ce dont chaque bot a besoin pour marcher en entier.
const MUSIC = ['Connect', 'Speak'];
const NEEDS = {
  Blacklist: ['BanMembers', 'ViewAuditLog'],
  Coin: ['AttachFiles'],
  'Gestion V4': ['ManageRoles', 'ManageChannels', 'ManageMessages', 'BanMembers', 'KickMembers', 'ModerateMembers', 'ManageGuild', 'ViewAuditLog', 'MoveMembers', 'MuteMembers', 'ManageNicknames', 'ManageWebhooks', 'AttachFiles'],
  'Ghost backup JS': ['Administrator'],
  Giveaway: ['AddReactions'],
  Musique: MUSIC,
  'Musique V2': MUSIC,
  'OAuth2 Restore': ['CreateInstantInvite'],
  Games: ['AttachFiles', 'ManageRoles', 'ManageChannels'],
  Sanction: ['ManageRoles', 'ManageMessages', 'BanMembers', 'KickMembers', 'ManageGuild'],
  Shield: ['BanMembers', 'KickMembers', 'ModerateMembers', 'ManageRoles', 'ManageMessages', 'ManageChannels', 'ViewAuditLog', 'ManageWebhooks'],
  Stats: ['AttachFiles'],
  Tribunal: ['ManageChannels', 'ManageRoles', 'ViewAuditLog', 'BanMembers', 'ModerateMembers', 'KickMembers', 'MoveMembers', 'MuteMembers', 'AttachFiles'],
  'Voice Master': ['ManageChannels', 'ManageRoles', 'MoveMembers', 'MuteMembers', 'Connect'],
};
const OWN = new Set(['Gestion', 'Gestion publique']);
const ID = /^\d{17,20}$/;
const s = n => (n > 1 ? 's' : '');

const missingOf = (guild, product) => (guild.members.me.permissions.has(P.Administrator) ? [] : (NEEDS[product] || []).filter(k => !guild.members.me.permissions.has(P[k])));
const permLines = missing => missing.map(k => `- ${LABELS[k][0]} (${LABELS[k][1]})`).join('\n');
function container(parts) {
  const c = new ContainerBuilder();
  parts.forEach((p, i) => { if (i) c.addSeparatorComponents(new SeparatorBuilder()); c.addTextDisplayComponents(new TextDisplayBuilder().setContent(p.slice(0, 1900))); });
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

// Ces bots s'installent tout seuls : salons, rôles et réglages.
const SETUP = new Set(['Games', 'Tribunal']);
// À l'arrivée sur un serveur : un message privé au propriétaire du bot, avec ce qui manque pour que tout marche.
function welcome(client, sub, dir) {
  client.on('guildCreate', async guild => {
    try {
      const ownerId = String(sub.ownerId || '');
      if (!ID.test(ownerId) || !guild.members?.me) return;
      const user = await client.users.fetch(ownerId);
      if (await guild.__ajout === false) return; // Gestion V4 est repartie : elle l’a déjà dit
      const missing = missingOf(guild, sub.product);
      const prefix = botowners.prefixOf(dir);
      const help = client.commands?.has('help') ? '`/help`' : prefix ? `\`${prefix}help\`` : '';
      await user.send(container([
        `## ${sub.name || sub.product} est arrivé sur ${guild.name}`,
        `${guild.memberCount} membre${s(guild.memberCount)}${help ? `. Les commandes sont dans ${help}` : ''}.${SETUP.has(sub.product) ? ` Pour tout installer d’un coup : \`${prefix}setupall\`.` : ''}`,
        missing.length ? `**Il me manque des permissions**\n${permLines(missing)}\n-# À cocher sur le serveur, dans Paramètres, Rôles, « ${guild.members.me.roles.botRole?.name || sub.name || 'le rôle du bot'} ».` : 'J’ai toutes les permissions qu’il me faut.',
        '-# Ce n’est pas toi qui l’as ajouté ? Désactive « Public Bot » dans le Developer Portal de Discord.',
      ]));
    } catch (e) { if (e.code !== 50007) console.warn('[arrivée]', e.message); } // 50007 : messages privés fermés
  });
}

module.exports = { OWN, welcome };
