const { getDb, saveDb, getUserPerm, getAllCommandsUpToPerm } = require('../utils/db.js');
const {
  buildRankEmbed,
  buildGestionEmbed,
  buildHelpEmbed,
  buildSanctionEmbed,
  buildAvertEmbed,
  buildBanListEmbed,
  buildMuteListEmbed,
  gestionOf,
  rankOf,
  buildAbsenceEmbed,
  buildRoleMembersEmbed,
  buildOnepageEmbed,
} = require('../utils/components.js');
const { membersOf } = require('../utils/members.js');
const { error, success } = require('../utils/ui.js');

// Permission minimale requise pour utiliser les boutons et menus, comme pour les commandes.
const REQUIRED_PERM = {
  banlist: 6,
  mutelist: 3,
  sanction: 1,
  avert: 3,
  gestion: 7,
  rank: 6,
  delsanction: 7,
  removeavert: 7,
  absencelist: 5,
  rolemembers: 1,
  onepage: 0,
};

function toPage(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : 1;
}

// Un avertissement est écrit deux fois (liste des avertissements et des sanctions) : les deux partent ensemble.
const sameAvert = (sanction, avert) => (sanction.avertId !== undefined
  ? String(sanction.avertId) === String(avert.id)
  : sanction.type === 'Avertissement' && sanction.reason === avert.reason && sanction.date === avert.date);
function dropLinked(list, match) {
  const i = (list || []).findIndex(match);
  if (i !== -1) list.splice(i, 1);
}
const done = (title, body) => {
  const { components, flags } = success(title, body);
  return { components, flags, allowedMentions: { parse: [] } };
};

function clampPage(page, total) {
  return Math.max(1, Math.min(Number.isFinite(page) ? page : 1, total));
}

// Valeur d'option : id stable (nouveaux elements) ou "i<index>" / index (anciennes donnees).
function indexFromValue(list, value) {
  const raw = String(value ?? '');
  if (/^i\d+$/.test(raw)) return parseInt(raw.slice(1), 10);
  const byId = list.findIndex(item => item && item.id !== undefined && String(item.id) === raw);
  if (byId !== -1) return byId;
  return /^\d+$/.test(raw) ? parseInt(raw, 10) : -1;
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;
    try {
      await handleComponent(interaction, client);
    } catch (e) {
      console.error('[sanction] interaction :', e);
      const payload = error(globalThis.__glowWhy?.(e) || 'Une erreur est survenue.', { ephemeral: true });
      try {
        if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
        else await interaction.reply(payload);
      } catch {}
    }
  }
};

async function handleComponent(interaction, client) {
  const [action, ...parts] = interaction.customId.split('_');
  const need = action === 'help' ? 0 : REQUIRED_PERM[action];
  if (need === undefined) return;
  if (!interaction.guild || !interaction.member) {
    return interaction.reply(error('Utilise ce panneau sur un serveur.', { ephemeral: true }));
  }
  const userPerm = getUserPerm(interaction.member);
  // Les boutons d'une commande donnée depuis Gestion marchent aussi.
  if (need > 0 && userPerm < need && !client?.commandGranted?.(interaction, action === 'avert' ? 'avertlist' : action)) {
    return interaction.reply(error(`Permission insuffisante (Perm ${need}).`, { ephemeral: true }));
  }

  // Le menu de l’aide ; les boutons `help_<page>` des aides déjà envoyées répondent toujours.
  if (action === 'help') {
    const page = interaction.isStringSelectMenu() ? interaction.values[0] : parts[0];
    const allCmds = getAllCommandsUpToPerm(userPerm, interaction);
    const result = buildHelpEmbed(page, userPerm, allCmds, allCmds.length);
    await interaction.update({ components: result.components, flags: result.flags });
    return;
  }

  if (interaction.isButton()) {
    if (['absencelist', 'onepage', 'rolemembers'].includes(action)) {
      const page = toPage(parts.at(-1)) + (parts[0] === 'next' ? 1 : -1);
      if (action === 'absencelist') return interaction.update(buildAbsenceEmbed(Object.values(getDb().absences || {}), interaction.guild, page));
      if (action === 'onepage') return interaction.update(buildOnepageEmbed(client, page));
      await interaction.deferUpdate();
      const members = await membersOf(interaction.guild, parts[1]);
      if (!members) return interaction.followUp(error('Impossible de charger les membres du serveur.', { ephemeral: true }));
      return interaction.editReply(buildRoleMembersEmbed(parts[1], members, page));
    }

    if (action === 'banlist') {
      const dir = parts[0];
      let page = toPage(parts[1]);
      if (dir === 'prev') page--;
      if (dir === 'next') page++;

      let bans;
      try {
        bans = await interaction.guild.bans.fetch();
      } catch {
        await interaction.reply(error('Impossible de lire la liste des bannis : il manque au bot la permission "Bannir des membres".', { ephemeral: true }));
        return;
      }
      const banArray = [...bans.values()];
      const totalPages = Math.max(1, Math.ceil(banArray.length / 15));
      page = clampPage(page, totalPages);
      const pageItems = banArray.slice((page - 1) * 15, page * 15);
      const result = buildBanListEmbed(
        { total: banArray.length, items: pageItems },
        page,
        totalPages
      );
      await interaction.update({ components: result.components, flags: result.flags });
      return;
    }

    if (action === 'mutelist') {
      const dir = parts[0];
      let page = toPage(parts[1]);
      if (dir === 'prev') page--;
      if (dir === 'next') page++;

      const db = getDb();
      const mutes = Object.values(db.mutes || {});
      const totalPages = Math.max(1, Math.ceil(mutes.length / 10));
      page = clampPage(page, totalPages);
      const result = buildMuteListEmbed(mutes, db.muteRole, page, totalPages);
      await interaction.update({ components: result.components, flags: result.flags });
      return;
    }

    if (action === 'sanction') {
      const dir = parts[0];
      const userId = parts[1];
      let page = toPage(parts[2]);
      if (dir === 'prev') page--;
      if (dir === 'next') page++;

      const db = getDb();
      const sanctions = db.sanctions?.[userId] || [];
      const totalPages = Math.max(1, Math.ceil(sanctions.length / 10));
      page = clampPage(page, totalPages);
      const target = await client.users.fetch(userId).catch(() => null);
      if (!target) { await interaction.reply(error('Utilisateur introuvable.', { ephemeral: true })); return; }
      const result = buildSanctionEmbed(target, sanctions, page, totalPages);
      await interaction.update({ components: result.components, flags: result.flags });
      return;
    }

    if (action === 'avert') {
      const dir = parts[0];
      const userId = parts[1];
      let page = toPage(parts[2]);
      if (dir === 'prev') page--;
      if (dir === 'next') page++;

      const db = getDb();
      const averts = db.avertissements?.[userId] || [];
      const totalPages = Math.max(1, Math.ceil(averts.length / 10));
      page = clampPage(page, totalPages);
      const target = await client.users.fetch(userId).catch(() => null);
      if (!target) { await interaction.reply(error('Utilisateur introuvable.', { ephemeral: true })); return; }
      const result = buildAvertEmbed(target, averts, page, totalPages);
      await interaction.update({ components: result.components, flags: result.flags });
      return;
    }

    if (action === 'gestion' && parts[0] === 'remove') {
      const userId = parts[1];
      const db = getDb();
      const member = await interaction.guild.members.fetch(userId).catch(() => null);
      if (!member) { await interaction.reply(error('Membre introuvable.', { ephemeral: true })); return; }

      const allGestionRoles = [
        ...(db.gestions?.staff || []),
        ...(db.gestions?.abus || []),
        ...(db.gestions?.animateur || []),
      ];

      await interaction.deferUpdate();
      let failed = 0;
      for (const roleId of allGestionRoles) {
        if (member.roles.cache.has(roleId)) {
          try { await member.roles.remove(roleId); } catch { failed++; }
        }
      }

      // La fiche se met à jour : le menu ne garde pas la gestion retirée.
      const target = await client.users.fetch(userId).catch(() => null);
      if (!target) { await interaction.followUp(error('Utilisateur introuvable.', { ephemeral: true })); return; }
      const result = buildGestionEmbed(target, db, failed
        ? `${failed} rôle(s) de gestion n'ont pas pu être retirés (permission ou hiérarchie du bot).`
        : 'Tous ses rôles de gestion ont été retirés.', failed ? gestionOf(member, db) : null);
      await interaction.editReply({ components: result.components, flags: result.flags });
      return;
    }

    if (action === 'rank' && parts[0] === 'apply') {
      const userId = parts[1];
      const selectedPerm = parseInt(parts[2], 10);
      if (!Number.isInteger(selectedPerm) || selectedPerm < 1 || selectedPerm > 12) {
        await interaction.reply(error('Perm invalide (1 à 12).', { ephemeral: true }));
        return;
      }
      const db = getDb();

      const member = await interaction.guild.members.fetch(userId).catch(() => null);
      if (!member) { await interaction.reply(error('Membre introuvable.', { ephemeral: true })); return; }

      // Personne ne donne plus que sa propre perm, ni ne touche à quelqu’un au-dessus de soi.
      const own = Math.max(userPerm, need);
      const held = (db.chefGestion || []).some(r => member.roles.cache.has(r)) ? 7 : 0;
      if (own < 12 && (selectedPerm > own || Math.max(rankOf(member, db) || 0, held) > own)) {
        await interaction.reply(error(`Tu es Perm ${own} : tu ne peux pas donner une perm plus haute, ni changer celle d’un membre au-dessus de toi.`, { ephemeral: true }));
        return;
      }
      await interaction.deferUpdate(); // plusieurs rôles à changer : plus de 3 secondes possibles

      let failed = 0;
      for (let p = 1; p <= 12; p++) {
        if (p === selectedPerm) continue;
        const roles = db.perms?.[p] || [];
        for (const roleId of roles) {
          if (member.roles.cache.has(roleId)) {
            try { await member.roles.remove(roleId); } catch { failed++; }
          }
        }
      }

      const rolesToAdd = db.perms?.[selectedPerm] || [];
      for (const roleId of rolesToAdd) {
        try { await member.roles.add(roleId); } catch { failed++; }
      }

      const target = await client.users.fetch(userId).catch(() => null);
      if (!target) { await interaction.followUp(error('Utilisateur introuvable.', { ephemeral: true })); return; }
      let confirmationMsg = `<@${userId}> est maintenant **Perm ${selectedPerm}**. Rôle(s) appliqué(s) : ${rolesToAdd.map(r => `<@&${r}>`).join(', ') || 'Aucun'}`;
      if (failed) confirmationMsg += `\nAttention : ${failed} modification(s) de rôle ont échoué (permission ou hiérarchie du bot).`;
      const result = buildRankEmbed(target, selectedPerm, db, confirmationMsg);

      await interaction.editReply({ components: result.components, flags: result.flags });
      return;
    }
  }

  if (interaction.isStringSelectMenu()) {
    if (action === 'rank' && parts[0] === 'perm' && parts[1] === 'select') {
      const userId = parts[2];
      const selectedPerm = parseInt(interaction.values[0], 10);
      if (!Number.isInteger(selectedPerm) || selectedPerm < 1 || selectedPerm > 12) {
        await interaction.reply(error('Perm invalide (1 à 12).', { ephemeral: true }));
        return;
      }
      const db = getDb();
      const target = await client.users.fetch(userId).catch(() => null);
      if (!target) { await interaction.reply(error('Utilisateur introuvable.', { ephemeral: true })); return; }

      const result = buildRankEmbed(target, selectedPerm, db);
      await interaction.update({ components: result.components, flags: result.flags });
      return;
    }

    if (action === 'delsanction' && parts[0] === 'select') {
      const userId = parts[1];
      const value = interaction.values[0];
      const db = getDb();
      const sanctions = db.sanctions?.[userId] || [];
      const index = indexFromValue(sanctions, value);
      if (index >= 0 && index < sanctions.length) {
        const removed = sanctions.splice(index, 1)[0];
        db.sanctions[userId] = sanctions;
        if (removed.type === 'Avertissement') dropLinked(db.avertissements?.[userId], a => sameAvert(removed, a));
        saveDb(db);
        await interaction.update(done('Sanction supprimée', `**${removed.type}** du ${removed.date} de <@${userId}>.`));
      } else {
        await interaction.reply(error('Sanction introuvable (déjà supprimée ?).', { ephemeral: true }));
      }
      return;
    }

    if (action === 'removeavert' && parts[0] === 'select') {
      const userId = parts[1];
      const value = interaction.values[0];
      const db = getDb();
      const averts = db.avertissements?.[userId] || [];
      const index = indexFromValue(averts, value);
      if (index >= 0 && index < averts.length) {
        const removed = averts.splice(index, 1)[0];
        db.avertissements[userId] = averts;
        dropLinked(db.sanctions?.[userId], x => sameAvert(x, removed));
        saveDb(db);
        await interaction.update(done('Avertissement retiré', `**Membre :** <@${userId}>\n**Raison :** ${removed.reason || 'Aucune raison'}`));
      } else {
        await interaction.reply(error('Avertissement introuvable (déjà retiré ?).', { ephemeral: true }));
      }
      return;
    }

    if (action === 'gestion' && parts[0] === 'select') {
      const userId = parts[1];
      const selectedType = interaction.values[0];
      const labelMap = { staff: 'Gestion Staff', abus: 'Gestion Abus', animateur: 'Animateur' };
      if (!labelMap[selectedType]) {
        await interaction.reply(error('Gestion invalide.', { ephemeral: true }));
        return;
      }
      const db = getDb();

      const member = await interaction.guild.members.fetch(userId).catch(() => null);
      if (!member) {
        await interaction.reply(error('Membre introuvable.', { ephemeral: true }));
        return;
      }

      const allGestionRoles = [
        ...(db.gestions?.staff || []),
        ...(db.gestions?.abus || []),
        ...(db.gestions?.animateur || []),
      ];
      await interaction.deferUpdate();
      let failed = 0;
      for (const roleId of allGestionRoles) {
        if (member.roles.cache.has(roleId)) {
          try { await member.roles.remove(roleId); } catch { failed++; }
        }
      }

      const rolesToAdd = db.gestions?.[selectedType] || [];
      for (const roleId of rolesToAdd) {
        try { await member.roles.add(roleId); } catch { failed++; }
      }

      const label = labelMap[selectedType];

      const target = await client.users.fetch(userId).catch(() => null);
      if (!target) {
        await interaction.followUp(error('Utilisateur introuvable.', { ephemeral: true }));
        return;
      }
      let confirmationMsg = `<@${userId}> a été placé dans **${label}**. Rôles appliqués : ${rolesToAdd.map(r => `<@&${r}>`).join(', ') || 'Aucun'}`;
      if (failed) confirmationMsg += `\nAttention : ${failed} modification(s) de rôle ont échoué (permission ou hiérarchie du bot).`;
      const result = buildGestionEmbed(target, db, confirmationMsg, failed ? null : selectedType);

      await interaction.editReply({
        components: result.components,
        flags: result.flags,
      });
      return;
    }
  }
}
