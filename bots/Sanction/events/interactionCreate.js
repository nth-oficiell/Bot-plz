const { getDb, saveDb, getUserPerm, getAllCommandsUpToPerm } = require('../utils/db.js');
const {
  buildRankEmbed,
  buildGestionEmbed,
  buildHelpEmbed,
  buildSanctionEmbed,
  buildAvertEmbed,
  buildBanListEmbed,
  buildMuteListEmbed,
} = require('../utils/components.js');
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
};

function toPage(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : 1;
}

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

  if (interaction.isButton()) {
    if (action === 'help') {
      const page = parts[0];
      const allCmds = getAllCommandsUpToPerm(userPerm, interaction);
      const result = buildHelpEmbed(page, userPerm, allCmds, allCmds.length);
      await interaction.update({ components: result.components, flags: result.flags });
      return;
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

      let failed = 0;
      for (const roleId of allGestionRoles) {
        if (member.roles.cache.has(roleId)) {
          try { await member.roles.remove(roleId); } catch { failed++; }
        }
      }

      await interaction.reply(failed
        ? error(`${failed} rôle(s) de gestion n'ont pas pu être retirés à <@${userId}> (permission ou hiérarchie du bot).`, { ephemeral: true })
        : success('Gestion retirée', `Tous les rôles de gestion ont été retirés à <@${userId}>.`, { ephemeral: true }));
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
      if (!target) { await interaction.reply(error('Utilisateur introuvable.', { ephemeral: true })); return; }
      let confirmationMsg = `<@${userId}> est maintenant **Perm ${selectedPerm}**. Rôle(s) appliqué(s) : ${rolesToAdd.map(r => `<@&${r}>`).join(', ') || 'Aucun'}`;
      if (failed) confirmationMsg += `\nAttention : ${failed} modification(s) de rôle ont échoué (permission ou hiérarchie du bot).`;
      const result = buildRankEmbed(target, selectedPerm, db, confirmationMsg);

      await interaction.update({ components: result.components, flags: result.flags });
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
        saveDb(db);
        await interaction.reply(success('Sanction supprimée', `**${removed.type}** du ${removed.date}`, { ephemeral: true }));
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
        if (db.sanctions?.[userId]) {
          const list = db.sanctions[userId];
          let sIdx = -1;
          if (removed?.id !== undefined) sIdx = list.findIndex(s => s.avertId !== undefined && String(s.avertId) === String(removed.id));
          if (sIdx === -1 && removed) {
            sIdx = list.findIndex(s => s.type === 'Avertissement' && s.reason === removed.reason && s.date === removed.date);
          }
          if (sIdx === -1) sIdx = list.findIndex(s => s.type === 'Avertissement');
          if (sIdx !== -1) list.splice(sIdx, 1);
        }
        saveDb(db);
        await interaction.reply(success('Avertissement retiré', `**Raison :** ${removed.reason || 'Aucune raison'}`, { ephemeral: true }));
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
        await interaction.reply(error('Utilisateur introuvable.', { ephemeral: true }));
        return;
      }
      let confirmationMsg = `<@${userId}> a été placé dans **${label}**. Rôles appliqués : ${rolesToAdd.map(r => `<@&${r}>`).join(', ') || 'Aucun'}`;
      if (failed) confirmationMsg += `\nAttention : ${failed} modification(s) de rôle ont échoué (permission ou hiérarchie du bot).`;
      const result = buildGestionEmbed(target, db, confirmationMsg);

      await interaction.update({
        components: result.components,
        flags: result.flags,
      });
      return;
    }
  }
}
