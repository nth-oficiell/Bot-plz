const {
  ButtonBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonStyle,
} = require('discord.js');
const { card, commandLines, fit, imageOf } = require('./ui.js');

const HELP_PAGES = {
  config: 'Config',
  admin: 'Admin',
  gestion: 'Gestion',
  staff: 'Staff',
  moderation: 'Modération',
};

const roleList = (roles, max = 900) => (roles || []).map(r => `<@&${r}>`).join(', ').slice(0, max) || 'Aucun rôle';

// Pagination : `ids` donne les customId des boutons précédent / page / suivant.
const pager = (ids, page, totalPages) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(ids[0]).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(page <= 1),
  new ButtonBuilder().setCustomId(ids[1]).setLabel(`${page}/${totalPages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
  new ButtonBuilder().setCustomId(ids[2]).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(page >= totalPages)
);

function buildHelpEmbed(page, userPerm, commands, totalCommands) {
  const list = getPageCommands(page, commands).map(c => ({ name: c.name, description: c.desc }));
  const buttons = Object.entries(HELP_PAGES).map(([key, label]) => new ButtonBuilder()
    .setCustomId(`help_${key}`)
    .setLabel(label)
    .setStyle(page === key ? ButtonStyle.Primary : ButtonStyle.Secondary));
  return card({
    title: `Aide · ${HELP_PAGES[page] || page}`,
    desc: `**Niveau :** Perm ${userPerm} · **Commandes visibles :** ${totalCommands}`,
    body: list.length ? fit(commandLines(list, require('./prefix').prefix())) : 'Aucune commande n\'est visible dans cette page.',
    rows: [new ActionRowBuilder().addComponents(buttons)],
  });
}

function buildUserEmbed(target, member) {
  const roles = member.roles.cache
    .filter(r => r.id !== member.guild.id)
    .sort((a, b) => b.position - a.position)
    .map(r => `<@&${r.id}>`)
    .slice(0, 6)
    .join(', ') || 'Aucun';
  const date = ts => (ts ? `<t:${Math.floor(ts / 1000)}:F> (<t:${Math.floor(ts / 1000)}:R>)` : 'Inconnu');
  const presence = member.presence?.status
    ? { online: 'En ligne', idle: 'Absent', dnd: 'Ne pas déranger', offline: 'Hors ligne' }[member.presence.status] || 'Inconnu'
    : 'Hors ligne';
  const activity = member.presence?.activities?.[0]?.name || null;

  return card({
    title: 'Informations utilisateur',
    desc: `<@${target.id}>`,
    thumb: imageOf(target),
    body: [
      `**ID :** \`${target.id}\`\n**Pseudo :** \`${target.username}\`\n**Nom global :** ${target.globalName || target.username}`,
      `**Compte créé :** ${date(target.createdTimestamp)}\n**Arrivée sur le serveur :** ${date(member.joinedTimestamp)}`,
      `**Présence :** ${presence}${activity ? `\n**Activité :** ${activity}` : ''}`,
      `**Rôles :** ${roles}`,
    ],
    rows: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel('Avatar').setStyle(ButtonStyle.Link).setURL(target.displayAvatarURL({ size: 1024 })),
      new ButtonBuilder().setLabel('Profil').setStyle(ButtonStyle.Link).setURL(`https://discord.com/users/${target.id}`)
    )],
  });
}

function buildSanctionEmbed(target, sanctions, page, totalPages) {
  const start = (page - 1) * 10;
  return card({
    title: 'Sanctions',
    desc: `<@${target.id}> · **${sanctions.length}** sanction(s)\n-# ID : ${target.id}`,
    thumb: imageOf(target),
    body: sanctions.length
      ? fit(sanctions.slice(start, start + 10).map((s, i) =>
        `**${start + i + 1}. ${s.type}** · ${s.date}\n-# └ ${s.reason || 'Aucune raison'}`))
      : 'Aucune sanction enregistrée pour cet utilisateur.',
    rows: [pager([`sanction_prev_${target.id}_${page}`, `sanction_page_${target.id}_${page}`, `sanction_next_${target.id}_${page}`], page, totalPages)],
  });
}

function buildAvertEmbed(target, averts, page, totalPages) {
  const start = (page - 1) * 10;
  return card({
    title: 'Avertissements',
    desc: `<@${target.id}> · **${averts.length}** avertissement(s)\n-# ID : ${target.id}`,
    thumb: imageOf(target),
    body: averts.length
      ? fit(averts.slice(start, start + 10).map((a, i) =>
        `**${start + i + 1}.** ${a.reason || 'Aucune raison'}\n-# └ ${a.date}`))
      : 'Aucun avertissement enregistré pour cet utilisateur.',
    rows: [pager([`avert_prev_${target.id}_${page}`, `avert_page_${target.id}`, `avert_next_${target.id}_${page}`], page, totalPages)],
  });
}

function buildBanListEmbed(bans, page, totalPages) {
  return card({
    title: 'Liste des bannis',
    desc: `**${bans.total}** membre(s) banni(s)`,
    body: bans.items.length
      ? fit(bans.items.map((b, i) =>
        `**${(page - 1) * 15 + i + 1}.** ${b.user.username} (\`${b.user.id}\`)\n-# └ ${b.reason || 'Aucune raison fournie.'}`))
      : 'Aucun banni.',
    rows: [pager([`banlist_prev_${page}`, `banlist_page_${page}`, `banlist_next_${page}`], page, totalPages)],
  });
}

function buildMuteListEmbed(mutes, muteRoleId, page, totalPages) {
  const start = (page - 1) * 10;
  return card({
    title: 'Liste des mutes',
    desc: `**${mutes.length}** mute(s) · **Rôle :** ${muteRoleId ? `<@&${muteRoleId}>` : 'non configuré'}`,
    body: mutes.length
      ? fit(mutes.slice(start, start + 10).map((m, i) =>
        `**${start + i + 1}.** <@${m.userId}> (\`${m.userId}\`)\n-# └ Durée : ${m.duration || 'permanent'}`))
      : 'Aucun mute actif.',
    rows: [pager([`mutelist_prev_${page}`, `mutelist_page_${page}`, `mutelist_next_${page}`], page, totalPages)],
  });
}

function buildRankEmbed(target, selectedPerm, db, confirmationMsg = null) {
  const select = new StringSelectMenuBuilder()
    .setCustomId(`rank_perm_select_${target.id}`)
    .setPlaceholder(`Perm ${selectedPerm}`)
    .addOptions(
      Array.from({ length: 12 }, (_, i) => ({
        label: `Perm ${i + 1}`,
        value: `${i + 1}`,
        default: selectedPerm === i + 1,
      }))
    );
  const apply = new ButtonBuilder()
    .setCustomId(`rank_apply_${target.id}_${selectedPerm}`)
    .setLabel('Rank')
    .setStyle(ButtonStyle.Success);

  return card({
    title: 'Panneau de rank',
    desc: `**Membre :** <@${target.id}>\n-# ID : ${target.id}`,
    thumb: imageOf(target),
    body: [
      'Choisis une perm puis clique sur **Rank** pour appliquer les rôles associés. Les rôles des autres perms lui seront retirés.',
      `**Perm sélectionnée :** ${selectedPerm}\n**Rôle(s) associé(s) :** ${roleList(db.perms?.[selectedPerm], 1500)}`,
      confirmationMsg,
    ],
    rows: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(apply)],
  });
}

function buildGestionEmbed(target, db, confirmationMsg = null) {
  const gestions = db.gestions || {};
  const types = [
    { key: 'staff', label: 'Gestion Staff', roles: gestions.staff || [] },
    { key: 'abus', label: 'Gestion Abus', roles: gestions.abus || [] },
    { key: 'animateur', label: 'Animateur', roles: gestions.animateur || [] },
  ];
  const select = new StringSelectMenuBuilder()
    .setCustomId(`gestion_select_${target.id}`)
    .setPlaceholder('Choisis une gestion')
    .addOptions(types.map(g => ({
      label: g.label,
      description: `${g.roles.length} rôle(s) associé(s)`,
      value: g.key,
    })));
  const remove = new ButtonBuilder()
    .setCustomId(`gestion_remove_${target.id}`)
    .setLabel('Retirer la gestion')
    .setStyle(ButtonStyle.Danger);

  return card({
    title: 'Attribution des gestions',
    desc: `**Membre :** <@${target.id}>\n-# ID : ${target.id}`,
    thumb: imageOf(target),
    body: [
      'Choisis une gestion à appliquer au membre, ou retire ses rôles de gestion.',
      types.map(g => `**${g.label} :** ${roleList(g.roles)}`).join('\n'),
      confirmationMsg,
    ],
    rows: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(remove)],
  });
}

function buildInviteEmbed(target, joins, leaves, invites) {
  return card({
    title: 'Invitations',
    desc: `<@${target.id}>\n-# ID : ${target.id}`,
    thumb: imageOf(target),
    body: `**Invitations :** ${invites}\n**Arrivées :** ${joins}\n**Départs :** ${leaves}`,
  });
}

function buildPermEmbed(db) {
  const gestions = db.gestions || {};
  return card({
    title: 'Permissions configurées',
    desc: 'Les rôles associés aux perms 1 à 12.',
    body: [
      fit(Object.entries(db.perms || {}).map(([p, roles]) => `**Perm ${p} :** ${roleList(roles)}`), 2400) || 'Aucune permission configurée.',
      `### Gestions (Perm 5)\n**Gestion Staff :** ${roleList(gestions.staff, 300)}\n**Gestion Abus :** ${roleList(gestions.abus, 300)}\n**Animateur :** ${roleList(gestions.animateur, 300)}`,
      `### Chef gestion (Perm 7)\n${roleList(db.chefGestion, 300)}`,
    ],
  });
}

function getPageCommands(page, userCommands) {
  const pages = {
    config: [
      { name: 'setperm', desc: 'Configurer les rôles associés à une permission.' },
      { name: 'setgest', desc: 'Configurer les rôles d\'une gestion.' },
      { name: 'setmute', desc: 'Configurer le rôle utilisé pour les mutes.' },
      { name: 'setchefgestion', desc: 'Configurer les rôles de Chef gestion (Perm 7).' },
    ],
    admin: [
      { name: 'help', desc: 'Afficher les commandes auxquelles tu as accès.' },
      { name: 'helpall', desc: 'Afficher les commandes sans description.' },
      { name: 'invite', desc: 'Afficher les joins et leaves d\'invitations d\'un utilisateur.' },
      { name: 'onepage', desc: 'Afficher toutes les commandes du bot sur une seule page.' },
      { name: 'perm', desc: 'Afficher les rôles configurés pour chaque permission.' },
    ],
    gestion: [
      { name: 'absence', desc: 'Définir ta propre absence.' },
      { name: 'absencelist', desc: 'Afficher les absences actuellement actives.' },
      { name: 'gestion', desc: 'Attribuer une gestion configurée à un utilisateur.' },
      { name: 'rank', desc: 'Ouvrir le panneau de rank d\'un utilisateur.' },
      { name: 'removeabsence', desc: 'Retirer ta propre absence active.' },
    ],
    staff: [
      { name: 'avertlist', desc: 'Afficher les avertissements d\'un utilisateur.' },
      { name: 'banlist', desc: 'Afficher les utilisateurs actuellement bannis.' },
      { name: 'banner', desc: 'Afficher la bannière d\'un utilisateur.' },
      { name: 'mutelist', desc: 'Afficher les utilisateurs actuellement mute.' },
      { name: 'pic', desc: 'Afficher la photo de profil d\'un utilisateur.' },
      { name: 'rolemembers', desc: 'Afficher les membres qui possèdent un rôle.' },
      { name: 'sanction', desc: 'Afficher les sanctions d\'un utilisateur.' },
      { name: 'staffstats', desc: 'Voir combien de sanctions chaque modérateur a données.' },
      { name: 'user', desc: 'Afficher les informations d\'un utilisateur.' },
    ],
    moderation: [
      { name: 'avert', desc: 'Ajouter un avertissement à un utilisateur.' },
      { name: 'clear', desc: 'Supprimer plusieurs messages du salon.' },
      { name: 'clearsanction', desc: 'Supprimer toutes les sanctions d\'un utilisateur.' },
      { name: 'delsanction', desc: 'Supprimer une sanction précise d\'un utilisateur.' },
      { name: 'kick', desc: 'Expulser un utilisateur du serveur.' },
      { name: 'mute', desc: 'Mute un utilisateur sans durée.' },
      { name: 'raison', desc: 'Corriger la raison d\'une sanction ou d\'un avertissement.' },
      { name: 'removeavert', desc: 'Retirer un avertissement précis d\'un utilisateur.' },
      { name: 'tempmute', desc: 'Appliquer un tempmute configuré à un utilisateur.' },
      { name: 'unban', desc: 'Retirer le ban d\'un utilisateur.' },
      { name: 'unmute', desc: 'Retirer le mute rôle d\'un utilisateur.' },
      { name: 'warn', desc: 'Appliquer un warn configuré à un utilisateur.' },
    ],
  };

  const available = pages[page] || [];
  return available.filter(c => userCommands.includes(c.name));
}

module.exports = { buildHelpEmbed, buildUserEmbed, buildSanctionEmbed, buildAvertEmbed, buildBanListEmbed, buildMuteListEmbed, buildRankEmbed, buildGestionEmbed, buildInviteEmbed, buildPermEmbed };
