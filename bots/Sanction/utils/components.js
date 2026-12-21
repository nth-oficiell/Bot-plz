const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SectionBuilder,
  ButtonBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ThumbnailBuilder,
  ButtonStyle,
  SeparatorSpacingSize,
  ComponentType,
} = require('discord.js');

const GESTION_ACCENT = 0x6366F1;

function buildHelpEmbed(page, userPerm, commands, totalCommands) {
  const pageNames = {
    config: 'Config',
    admin: 'Admin',
    gestion: 'Gestion',
    staff: 'Staff',
    moderation: 'Moderation',
  };

  const pageTitle = pageNames[page] || page;

  const pageCommands = getPageCommands(page, commands);

  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Aide - ${pageTitle}`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Niveau actuel : \`Perm ${userPerm}\`\nCommandes visibles : **${totalCommands}**\nDans cette page : **${pageCommands.length}**`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  if (pageCommands.length === 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent('Aucune commande n\'est visible dans cette page.')
    );
  } else {
    const cmdText = pageCommands.map(c => `- \`/${c.name}\` : ${c.desc}`).join('\n');
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(cmdText)
    );
  }

  container.addSeparatorComponents(
    new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
  );
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent('-# © NexStudio'));

  const pages = ['config', 'admin', 'gestion', 'staff', 'moderation'];
  const row1 = new ActionRowBuilder();
  const row2 = new ActionRowBuilder();

  ['config', 'admin', 'gestion'].forEach(p => {
    row1.addComponents(
      new ButtonBuilder()
        .setCustomId(`help_${p}`)
        .setLabel(pageNames[p])
        .setStyle(page === p ? ButtonStyle.Primary : ButtonStyle.Secondary)
    );
  });

  ['staff', 'moderation'].forEach(p => {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`help_${p}`)
        .setLabel(pageNames[p])
        .setStyle(page === p ? ButtonStyle.Primary : ButtonStyle.Secondary)
    );
  });

  return { components: [container, row1, row2], flags: 1 << 15 };
}

function buildUserEmbed(target, member) {
  const roles = member.roles.cache
    .filter(r => r.id !== member.guild.id)
    .sort((a, b) => b.position - a.position)
    .map(r => `<@&${r.id}>`)
    .slice(0, 6)
    .join(', ') || 'Aucun';

  const createdAt = `<t:${Math.floor(target.createdTimestamp / 1000)}:F>`;
  const joinedAt = member.joinedTimestamp
    ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:F>`
    : 'Inconnu';

  const presence = member.presence?.status
    ? { online: 'En ligne', idle: 'Absent', dnd: 'Ne pas déranger', offline: 'Hors ligne' }[member.presence.status] || 'Inconnu'
    : 'Hors ligne';

  const activity = member.presence?.activities?.[0]?.name || null;

  const section = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Informations utilisateur`)
    )
    .setThumbnailAccessory(
      new ThumbnailBuilder().setURL(target.displayAvatarURL({ size: 256 }))
    );

  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addSectionComponents(section)
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Utilisateur : <@${target.id}>\nID : \`${target.id}\`\nTag : \`${target.discriminator !== '0' ? target.discriminator : target.globalName || target.username}\`\nNom global : ${target.globalName || target.username}`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Création du compte : ${createdAt}\nArrivée sur le serveur : ${joinedAt}`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Présence : ${presence}${activity ? `\nStatut perso : ${activity}` : ''}`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`Rôles : ${roles}`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Avatar')
      .setStyle(ButtonStyle.Link)
      .setURL(target.displayAvatarURL({ size: 1024 })),
    new ButtonBuilder()
      .setLabel('Bannière compte')
      .setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/users/${target.id}`)
  );

  return { components: [container, row], flags: 1 << 15 };
}

function buildSanctionEmbed(target, sanctions, page, totalPages) {
  const section = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Sanctions utilisateur`)
    )
    .setThumbnailAccessory(
      new ThumbnailBuilder().setURL(target.displayAvatarURL({ size: 256 }))
    );

  let content = `Utilisateur : <@${target.id}>\nID : \`${target.id}\`\nTag : \`${target.discriminator !== '0' ? target.discriminator : target.username}\`\nSanctions : **${sanctions.length}**\nPage : **${page}/${totalPages}**`;

  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addSectionComponents(section)
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(content)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  if (sanctions.length === 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent('Aucune sanction enregistrée pour cet utilisateur.')
    );
  } else {
    const pageItems = sanctions.slice((page - 1) * 10, page * 10);
    const list = pageItems.map((s, i) =>
      `${(page - 1) * 10 + i + 1}. **${s.type}** - ${s.reason || 'Aucune raison'} *(${s.date})*`
    ).join('\n').slice(0, 3900);
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(list)
    );
  }

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`sanction_prev_${target.id}_${page}`)
      .setLabel('Précédent')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`sanction_page_${target.id}_${page}`)
      .setLabel(`Page ${page}/${totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`sanction_next_${target.id}_${page}`)
      .setLabel('Suivant')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages)
  );

  return { components: [container, navRow], flags: 1 << 15 };
}

function buildAvertEmbed(target, averts, page, totalPages) {
  const section = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Avertissements utilisateur`)
    )
    .setThumbnailAccessory(
      new ThumbnailBuilder().setURL(target.displayAvatarURL({ size: 256 }))
    );

  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addSectionComponents(section)
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Utilisateur : <@${target.id}>\nID : \`${target.id}\`\nTag : \`${target.username}\`\nAvertissements : **${averts.length}**\nPage : **${page}/${totalPages}**`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  if (averts.length === 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent('Aucun avertissement enregistré pour cet utilisateur.')
    );
  } else {
    const pageItems = averts.slice((page - 1) * 10, page * 10);
    const list = pageItems.map((a, i) =>
      `${(page - 1) * 10 + i + 1}. ${a.reason || 'Aucune raison'} *(${a.date})*`
    ).join('\n').slice(0, 3900);
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(list)
    );
  }

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`avert_prev_${target.id}_${page}`)
      .setLabel('Précédent')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`avert_page_${target.id}`)
      .setLabel(`Page ${page}/${totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`avert_next_${target.id}_${page}`)
      .setLabel('Suivant')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages)
  );

  return { components: [container, navRow], flags: 1 << 15 };
}

function buildBanListEmbed(bans, page, totalPages) {
  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Liste des bannis`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Bannis : **${bans.total}**\nPage : **${page}/${totalPages}**`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  if (bans.items.length === 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent('Aucun banni.')
    );
  } else {
    const list = bans.items.map((b, i) =>
      `${(page - 1) * 15 + i + 1}. ${b.user.username} (\`${b.user.id}\`) - ${b.reason || 'Aucune raison fournie.'}`
    ).join('\n').slice(0, 3900);
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(list)
    );
  }

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`banlist_prev_${page}`)
      .setLabel('Précédent')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`banlist_page_${page}`)
      .setLabel(`Page ${page}/${totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`banlist_next_${page}`)
      .setLabel('Suivant')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages)
  );

  return { components: [container, navRow], flags: 1 << 15 };
}

function buildMuteListEmbed(mutes, muteRoleId, page, totalPages) {
  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Liste des mutes`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Rôle de mute : ${muteRoleId ? `<@&${muteRoleId}>` : 'Non configuré'}\nMutes : **${mutes.length}**\nPage : **${page}/${totalPages}**`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  if (mutes.length === 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent('Aucun mute actif.')
    );
  } else {
    const pageItems = mutes.slice((page - 1) * 10, page * 10);
    const list = pageItems.map((m, i) =>
      `${(page - 1) * 10 + i + 1}. <@${m.userId}> (\`${m.username}\` | \`${m.userId}\`) | ${m.duration || 'permanent'}`
    ).join('\n').slice(0, 3900);
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(list)
    );
  }

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mutelist_prev_${page}`)
      .setLabel('Précédent')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`mutelist_page_${page}`)
      .setLabel(`Page ${page}/${totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`mutelist_next_${page}`)
      .setLabel('Suivant')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages)
  );

  return { components: [container, navRow], flags: 1 << 15 };
}

function buildRankEmbed(target, selectedPerm, db, confirmationMsg = null) {
  const perms = db.perms || {};
  const roleIds = perms[selectedPerm] || [];
  const roleList = roleIds.length > 0 ? roleIds.map(r => `<@&${r}>`).join(', ').slice(0, 3500) : 'Aucun rôle configuré';

  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Panneau de Rank`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Utilisateur cible : <@${target.id}>\n(\`${target.id}\`)\nChoisis une perm puis clique sur **Rank** pour appliquer les rôles associés. Les rôles des autres perms lui seront retirés.`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`Perm sélectionnée : \`Perm ${selectedPerm}\`\nRôle(s) associé(s) : ${roleList}`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  if (confirmationMsg) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(confirmationMsg)
    );
    container.addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );
  }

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

  const applyBtn = new ButtonBuilder()
    .setCustomId(`rank_apply_${target.id}_${selectedPerm}`)
    .setLabel('Rank')
    .setStyle(ButtonStyle.Success);

  const selectRow = new ActionRowBuilder().addComponents(select);
  const btnRow = new ActionRowBuilder().addComponents(applyBtn);
  return { components: [container, selectRow, btnRow], flags: 1 << 15 };
}

function buildGestionEmbed(target, db, confirmationMsg = null) {
  const gestions = db.gestions || {};
  const gestionTypes = [
    { key: 'staff', label: 'Gestion Staff', roles: gestions.staff || [] },
    { key: 'abus', label: 'Gestion Abus', roles: gestions.abus || [] },
    { key: 'animateur', label: 'Animateur', roles: gestions.animateur || [] },
  ];

  const detailText = gestionTypes.map(g => {
    const roleList = g.roles.map(r => `<@&${r}>`).join(', ') || 'Aucun rôle configuré';
    return `- **${g.label}** : ${roleList}`;
  }).join('\n').slice(0, 3900);

  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Attribution des gestions`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Utilisateur cible : <@${target.id}>\n(\`${target.id}\`)\nChoisis une gestion à appliquer au membre cible, ou retire ses rôles de gestion.`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(detailText)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );

  if (confirmationMsg) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(confirmationMsg)
    );
    container.addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    );
  }

  const select = new StringSelectMenuBuilder()
    .setCustomId(`gestion_select_${target.id}`)
    .setPlaceholder('Choisis une gestion')
    .addOptions(
      gestionTypes.map(g => ({
        label: g.label,
        description: `${g.roles.length} rôle(s) associé(s)`,
        value: g.key,
      }))
    );

  const removeBtn = new ButtonBuilder()
    .setCustomId(`gestion_remove_${target.id}`)
    .setLabel('Retirer la gestion')
    .setStyle(ButtonStyle.Danger);

  const selectRow = new ActionRowBuilder().addComponents(select);
  const btnRow = new ActionRowBuilder().addComponents(removeBtn);

  return { components: [container, selectRow, btnRow], flags: 1 << 15 };
}

function buildInviteEmbed(target, joins, leaves, invites) {
  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Invitations`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `Utilisateur : <@${target.id}> (\`${target.id}\`)\nJoins : **${joins}**\nLeaves : **${leaves}**\nInvites : **${invites}**`
      )
    );

  return { components: [container], flags: 1 << 15 };
}

function buildPermEmbed(db) {
  const perms = db.perms || {};
  const lines = Object.entries(perms).map(([p, roles]) => {
    const roleList = roles.length > 0 ? roles.map(r => `<@&${r}>`).join(', ') : 'Aucun rôle';
    return `- **Perm ${p}** : ${roleList}`;
  }).join('\n').slice(0, 3000);

  const gestions = db.gestions || {};
  const gestionLabels = { staff: 'Gestion Staff', abus: 'Gestion Abus', animateur: 'Animateur' };
  const gestionLines = ['staff', 'abus', 'animateur'].map(key => {
    const roles = gestions[key] || [];
    const roleList = roles.length > 0 ? roles.map(r => `<@&${r}>`).join(', ').slice(0, 900) : 'Aucun rôle';
    return `- **${gestionLabels[key]}** : ${roleList}`;
  }).join('\n');

  const chefGestionRoles = db.chefGestion || [];
  const chefGestionLine = chefGestionRoles.length > 0
    ? chefGestionRoles.map(r => `<@&${r}>`).join(', ').slice(0, 900)
    : 'Aucun rôle';

  const container = new ContainerBuilder().setAccentColor(GESTION_ACCENT)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## Permissions configurées`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        'Les rôles ci-dessous correspondent aux `perm 1` à `perm 12`.'
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(lines || 'Aucune permission configurée.')
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`**Gestions (Perm 5)** :\n${gestionLines}`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`**Chef gestion (Perm 7)** : ${chefGestionLine}`)
    );

  return { components: [container], flags: 1 << 15 };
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
      { name: 'user', desc: 'Afficher les informations d\'un utilisateur.' },
    ],
    moderation: [
      { name: 'avert', desc: 'Ajouter un avertissement à un utilisateur.' },
      { name: 'clear', desc: 'Supprimer plusieurs messages du salon.' },
      { name: 'clearsanction', desc: 'Supprimer toutes les sanctions d\'un utilisateur.' },
      { name: 'delsanction', desc: 'Supprimer une sanction précise d\'un utilisateur.' },
      { name: 'kick', desc: 'Expulser un utilisateur du serveur.' },
      { name: 'mute', desc: 'Mute un utilisateur sans durée.' },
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
