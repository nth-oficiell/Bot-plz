const {
  ButtonBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonStyle,
} = require('discord.js');
const { card, commandLines, cut, fit, imageOf } = require('./ui.js');

const HELP_PAGES = {
  config: ['Réglages', 'Rôles des perms, des gestions et du mute'],
  admin: ['Aide et infos', 'Aide, invitations, perms configurées'],
  gestion: ['Équipe', 'Absences, gestions et grades'],
  staff: ['Consulter', 'Listes, profils et sanctions'],
  moderation: ['Modération', 'Avertir, mute, expulser, corriger'],
};

const roleList = (roles, max = 900) => (roles || []).map(r => `<@&${r}>`).join(', ').slice(0, max) || '*aucun*';

// Pagination : `ids` donne les customId des boutons précédent / page / suivant.
const pager = (ids, page, totalPages) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(ids[0]).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(page <= 1),
  new ButtonBuilder().setCustomId(ids[1]).setLabel(`${page}/${totalPages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
  new ButtonBuilder().setCustomId(ids[2]).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(page >= totalPages)
);

function buildHelpEmbed(page, userPerm, commands, totalCommands) {
  const list = getPageCommands(page, commands).map(c => ({ name: c.name, description: c.desc }));
  const menu = new StringSelectMenuBuilder()
    .setCustomId('help_page')
    .setPlaceholder('Choisis un thème')
    .addOptions(Object.entries(HELP_PAGES).map(([value, [label, description]]) => ({ value, label, description, default: value === page })));
  return card({
    title: `Aide : ${(HELP_PAGES[page]?.[0] || page).toLowerCase()}`,
    desc: `**Niveau :** Perm ${userPerm}\n**Commandes visibles :** ${totalCommands}`,
    body: list.length ? fit(commandLines(list, require('./prefix').prefix())) : '*Aucune commande pour toi dans ce thème.*',
    rows: [new ActionRowBuilder().addComponents(menu)],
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
    title: 'Membre',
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
        `**${start + i + 1}. ${s.type}** · ${s.date}\n-# └ ${cut(s.reason || 'Aucune raison')}`))
      : '*Aucune sanction enregistrée.*',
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
        `**${start + i + 1}.** ${cut(a.reason || 'Aucune raison')}\n-# └ ${a.date}`))
      : '*Aucun avertissement enregistré.*',
    rows: [pager([`avert_prev_${target.id}_${page}`, `avert_page_${target.id}`, `avert_next_${target.id}_${page}`], page, totalPages)],
  });
}

function buildBanListEmbed(bans, page, totalPages) {
  return card({
    title: 'Liste des bannis',
    desc: `**${bans.total}** membre(s) banni(s)`,
    body: bans.items.length
      ? fit(bans.items.map((b, i) =>
        `**${(page - 1) * 15 + i + 1}.** ${b.user.username} (\`${b.user.id}\`)\n-# └ ${cut(b.reason || 'Aucune raison fournie.', 120)}`))
      : '*Personne n’est banni.*',
    rows: [pager([`banlist_prev_${page}`, `banlist_page_${page}`, `banlist_next_${page}`], page, totalPages)],
  });
}

function buildMuteListEmbed(mutes, muteRoleId, page, totalPages) {
  const start = (page - 1) * 10;
  return card({
    title: 'Liste des mutes',
    desc: `**${mutes.length}** mute(s) · **Rôle :** ${muteRoleId ? `<@&${muteRoleId}>` : '*à choisir*'}`,
    body: mutes.length
      ? fit(mutes.slice(start, start + 10).map((m, i) =>
        `**${start + i + 1}.** <@${m.userId}> (\`${m.userId}\`)\n-# └ Durée : ${m.duration || 'permanent'}`))
      : '*Aucun mute en cours.*',
    rows: [pager([`mutelist_prev_${page}`, `mutelist_page_${page}`, `mutelist_next_${page}`], page, totalPages)],
  });
}

// Le grade le plus haut dont le membre a un rôle (null : aucun).
const rankOf = (member, db) => {
  for (let p = 12; p >= 1; p--) if ((db.perms?.[p] || []).some(r => member?.roles.cache.has(r))) return p;
  return null;
};
const GESTIONS = { staff: 'Gestion Staff', abus: 'Gestion Abus', animateur: 'Animateur' };
const gestionOf = (member, db) => Object.keys(GESTIONS).find(k => {
  const roles = db.gestions?.[k] || [];
  return roles.length && roles.every(r => member?.roles.cache.has(r));
}) || null;

function buildRankEmbed(target, selectedPerm, db, confirmationMsg = null) {
  const select = new StringSelectMenuBuilder()
    .setCustomId(`rank_perm_select_${target.id}`)
    .setPlaceholder('Choisis la perm à donner')
    .addOptions(
      Array.from({ length: 12 }, (_, i) => {
        const n = db.perms?.[i + 1]?.length || 0;
        return { label: `Perm ${i + 1}`, value: `${i + 1}`, description: n ? `${n} rôle${n > 1 ? 's' : ''}` : 'Aucun rôle réglé', default: selectedPerm === i + 1 };
      })
    );
  const apply = new ButtonBuilder()
    .setCustomId(`rank_apply_${target.id}_${selectedPerm}`)
    .setLabel(`Donner la perm ${selectedPerm}`)
    .setStyle(ButtonStyle.Secondary);

  return card({
    title: 'Grade',
    desc: `**Membre :** <@${target.id}>\n-# ID : ${target.id}`,
    thumb: imageOf(target),
    body: [
      `**Perm choisie :** ${selectedPerm}\n**Rôles :** ${roleList(db.perms?.[selectedPerm], 1500)}\n-# Les rôles des autres perms lui seront retirés.`,
      confirmationMsg,
    ],
    rows: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(apply)],
  });
}

function buildGestionEmbed(target, db, confirmationMsg = null, current = null) {
  const types = Object.entries(GESTIONS).map(([key, label]) => ({ key, label, roles: db.gestions?.[key] || [] }));
  const select = new StringSelectMenuBuilder()
    .setCustomId(`gestion_select_${target.id}`)
    .setPlaceholder('Choisis la gestion à donner')
    .addOptions(types.map(g => ({
      label: g.label,
      description: g.roles.length ? `${g.roles.length} rôle${g.roles.length > 1 ? 's' : ''}` : 'Aucun rôle réglé',
      value: g.key,
      default: g.key === current,
    })));
  const remove = new ButtonBuilder()
    .setCustomId(`gestion_remove_${target.id}`)
    .setLabel('Retirer la gestion')
    .setStyle(ButtonStyle.Secondary);

  return card({
    title: 'Gestions',
    desc: `**Membre :** <@${target.id}>\n**En ce moment :** ${GESTIONS[current] || '*aucune*'}\n-# ID : ${target.id}`,
    thumb: imageOf(target),
    body: [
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

// Une phrase courte par commande, pour l’aide et /onepage.
const THEMES = {
  config: {
    setperm: 'Régler les rôles d’une perm',
    setgest: 'Régler les rôles d’une gestion',
    setmute: 'Choisir le rôle de mute',
    setchefgestion: 'Régler les rôles Chef gestion',
  },
  admin: {
    help: 'Tes commandes, par thème',
    helpall: 'Tes commandes en une liste',
    invite: 'Invitations d’un membre',
    onepage: 'Toutes les commandes du bot',
    perm: 'Rôles de chaque perm',
  },
  gestion: {
    absence: 'Déclarer ton absence',
    absencelist: 'Voir les absences',
    gestion: 'Donner ou retirer une gestion',
    rank: 'Donner une perm',
    removeabsence: 'Retirer ton absence',
  },
  staff: {
    avertlist: 'Avertissements d’un membre',
    banlist: 'Membres bannis',
    banner: 'Bannière d’un membre',
    mutelist: 'Membres mute',
    pic: 'Photo d’un membre',
    rolemembers: 'Qui a ce rôle',
    sanction: 'Sanctions d’un membre',
    staffstats: 'Sanctions par modérateur',
    user: 'Fiche d’un membre',
  },
  moderation: {
    avert: 'Avertir un membre',
    clear: 'Effacer des messages',
    clearsanction: 'Effacer toutes ses sanctions',
    delsanction: 'Supprimer une sanction',
    kick: 'Expulser un membre',
    mute: 'Mute sans durée',
    raison: 'Corriger une raison',
    removeavert: 'Retirer un avertissement',
    tempmute: 'Mute pour une durée',
    unban: 'Débannir un membre',
    unmute: 'Retirer un mute',
    warn: 'Donner un warn',
  },
};
const getPageCommands = (page, userCommands) => Object.entries(THEMES[page] || {})
  .filter(([name]) => userCommands.includes(name))
  .map(([name, desc]) => ({ name, desc }));

// Listes en pages. Les boutons portent `<commande>_prev_<page>` (ou `<commande>_prev_<id>_<page>`).
const PER_PAGE = 12;
function listCard({ command, id, page, items, lines, empty, ...options }) {
  const totalPages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const p = Math.max(1, Math.min(Number(page) || 1, totalPages));
  const start = (p - 1) * PER_PAGE;
  const key = id ? `${command}_%_${id}_${p}` : `${command}_%_${p}`;
  return card({
    ...options,
    body: items.length ? fit(items.slice(start, start + PER_PAGE).map((x, i) => lines(x, start + i + 1))) : empty,
    rows: totalPages > 1 ? [pager(['prev', 'page', 'next'].map(d => key.replace('%', d)), p, totalPages)] : [],
  });
}

const buildAbsenceEmbed = (absences, guild, page) => listCard({
  command: 'absencelist', page, items: absences,
  title: 'Absences',
  desc: `**${absences.length}** absence(s) en cours`,
  thumb: imageOf(guild),
  lines: (a, n) => `**${n}.** <@${a.userId}> : ${cut(a.raison, 150)}\n-# Durée ${cut(a.duree, 50)}, depuis le ${a.date}`,
  empty: '*Personne n’est absent.*',
});

const buildRoleMembersEmbed = (roleId, members, page) => listCard({
  command: 'rolemembers', id: roleId, page, items: members,
  title: 'Membres du rôle',
  desc: `<@&${roleId}> : **${members.length}** membre(s)`,
  lines: (m, n) => `**${n}.** <@${m.id}> (\`${m.user.username}\`)`,
  empty: '*Personne n’a ce rôle.*',
});

const buildOnepageEmbed = (client, page) => {
  const all = Object.values(THEMES).flatMap(t => Object.entries(t)).sort((a, b) => a[0].localeCompare(b[0]));
  return listCard({
    command: 'onepage', page, items: all,
    title: 'Toutes les commandes',
    desc: `**${all.length}** commandes`,
    thumb: imageOf(client.user),
    lines: ([name, desc]) => `\`/${name}\` ${desc}`,
  });
};

module.exports = { buildHelpEmbed, buildUserEmbed, buildSanctionEmbed, buildAvertEmbed, buildBanListEmbed, buildMuteListEmbed, buildRankEmbed, buildGestionEmbed, buildInviteEmbed, buildPermEmbed, rankOf, gestionOf, buildAbsenceEmbed, buildRoleMembersEmbed, buildOnepageEmbed };
