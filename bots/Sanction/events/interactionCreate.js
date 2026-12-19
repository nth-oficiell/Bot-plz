const { getDb, saveDb, getUserPerm, getCommandsForPerm, getAllCommandsUpToPerm } = require('../utils/db.js');
const {
  buildRankEmbed,
  buildGestionEmbed,
  buildHelpEmbed,
  buildSanctionEmbed,
  buildAvertEmbed,
  buildBanListEmbed,
  buildMuteListEmbed,
} = require('../utils/components.js');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (interaction.isButton()) {
      const [action, ...parts] = interaction.customId.split('_');

      if (action === 'help') {
        const page = parts[0];
        const db = getDb();
        const member = interaction.member;
        const userPerm = getUserPerm(member);
        const allCmds = getAllCommandsUpToPerm(userPerm);
        const result = buildHelpEmbed(page, userPerm, allCmds, allCmds.length);
        await interaction.update({ components: result.components, flags: result.flags });
        return;
      }

      if (action === 'banlist') {
        const dir = parts[0];
        let page = parseInt(parts[1]);
        if (dir === 'prev') page--;
        if (dir === 'next') page++;

        const bans = await interaction.guild.bans.fetch();
        const banArray = [...bans.values()];
        const totalPages = Math.max(1, Math.ceil(banArray.length / 15));
        page = Math.max(1, Math.min(page, totalPages));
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
        let page = parseInt(parts[1]);
        if (dir === 'prev') page--;
        if (dir === 'next') page++;

        const db = getDb();
        const mutes = Object.values(db.mutes || {});
        const totalPages = Math.max(1, Math.ceil(mutes.length / 10));
        page = Math.max(1, Math.min(page, totalPages));
        const result = buildMuteListEmbed(mutes, db.muteRole, page, totalPages);
        await interaction.update({ components: result.components, flags: result.flags });
        return;
      }

      if (action === 'sanction') {
        const dir = parts[0];
        const userId = parts[1];
        let page = parseInt(parts[2]);
        if (dir === 'prev') page--;
        if (dir === 'next') page++;

        const db = getDb();
        const sanctions = db.sanctions?.[userId] || [];
        const totalPages = Math.max(1, Math.ceil(sanctions.length / 10));
        page = Math.max(1, Math.min(page, totalPages));
        const target = await client.users.fetch(userId).catch(() => null);
        if (!target) { await interaction.reply({ content: 'Utilisateur introuvable.', ephemeral: true }); return; }
        const result = buildSanctionEmbed(target, sanctions, page, totalPages);
        await interaction.update({ components: result.components, flags: result.flags });
        return;
      }

      if (action === 'avert') {
        const dir = parts[0];
        const userId = parts[1];
        let page = parseInt(parts[2]);
        if (dir === 'prev') page--;
        if (dir === 'next') page++;

        const db = getDb();
        const averts = db.avertissements?.[userId] || [];
        const totalPages = Math.max(1, Math.ceil(averts.length / 10));
        page = Math.max(1, Math.min(page, totalPages));
        const target = await client.users.fetch(userId).catch(() => null);
        if (!target) { await interaction.reply({ content: 'Utilisateur introuvable.', ephemeral: true }); return; }
        const result = buildAvertEmbed(target, averts, page, totalPages);
        await interaction.update({ components: result.components, flags: result.flags });
        return;
      }

      if (action === 'gestion' && parts[0] === 'remove') {
        const userId = parts[1];
        const db = getDb();
        const member = await interaction.guild.members.fetch(userId).catch(() => null);
        if (!member) { await interaction.reply({ content: 'Membre introuvable.', ephemeral: true }); return; }

        const allGestionRoles = [
          ...(db.gestions?.staff || []),
          ...(db.gestions?.abus || []),
          ...(db.gestions?.animateur || []),
        ];

        for (const roleId of allGestionRoles) {
          if (member.roles.cache.has(roleId)) {
            await member.roles.remove(roleId).catch(() => {});
          }
        }

        await interaction.reply({
          content: `Tous les rôles de gestion ont été retirés à <@${userId}>.`,
          ephemeral: true
        });
        return;
      }

      if (action === 'rank' && parts[0] === 'apply') {
        const userId = parts[1];
        const selectedPerm = parseInt(parts[2]);
        const db = getDb();

        const member = await interaction.guild.members.fetch(userId).catch(() => null);
        if (!member) { await interaction.reply({ content: 'Membre introuvable.', ephemeral: true }); return; }

        for (let p = 1; p <= 12; p++) {
          if (p === selectedPerm) continue;
          const roles = db.perms?.[p] || [];
          for (const roleId of roles) {
            if (member.roles.cache.has(roleId)) {
              await member.roles.remove(roleId).catch(() => {});
            }
          }
        }

        const rolesToAdd = db.perms?.[selectedPerm] || [];
        for (const roleId of rolesToAdd) {
          await member.roles.add(roleId).catch(() => {});
        }

        const target = await client.users.fetch(userId).catch(() => null);
        const confirmationMsg = `<@${userId}> est maintenant **Perm ${selectedPerm}**. Rôle(s) appliqué(s) : ${rolesToAdd.map(r => `<@&${r}>`).join(', ') || 'Aucun'}`;
        const result = buildRankEmbed(target, selectedPerm, db, confirmationMsg);

        await interaction.update({ components: result.components, flags: result.flags });
        return;
      }
    }

    if (interaction.isStringSelectMenu()) {
      const [action, ...parts] = interaction.customId.split('_');

      if (action === 'rank' && parts[0] === 'perm' && parts[1] === 'select') {
        const userId = parts[2];
        const selectedPerm = parseInt(interaction.values[0]);
        const db = getDb();
        const target = await client.users.fetch(userId).catch(() => null);
        if (!target) { await interaction.reply({ content: 'Utilisateur introuvable.', ephemeral: true }); return; }

        const result = buildRankEmbed(target, selectedPerm, db);
        await interaction.update({ components: result.components, flags: result.flags });
        return;
      }

      if (action === 'delsanction' && parts[0] === 'select') {
        const userId = parts[1];
        const index = parseInt(interaction.values[0]);
        const db = getDb();
        const sanctions = db.sanctions?.[userId] || [];
        if (index >= 0 && index < sanctions.length) {
          const removed = sanctions.splice(index, 1)[0];
          db.sanctions[userId] = sanctions;
          saveDb(db);
          await interaction.reply({
            content: `Sanction **${removed.type}** du ${removed.date} supprimée.`,
            ephemeral: true
          });
        } else {
          await interaction.reply({ content: 'Index invalide.', ephemeral: true });
        }
        return;
      }

      if (action === 'removeavert' && parts[0] === 'select') {
        const userId = parts[1];
        const index = parseInt(interaction.values[0]);
        const db = getDb();
        const averts = db.avertissements?.[userId] || [];
        if (index >= 0 && index < averts.length) {
          averts.splice(index, 1);
          db.avertissements[userId] = averts;
          if (db.sanctions?.[userId]) {
            const sIdx = db.sanctions[userId].findIndex(s => s.type === 'Avertissement');
            if (sIdx !== -1) db.sanctions[userId].splice(sIdx, 1);
          }
          saveDb(db);
          await interaction.reply({ content: `Avertissement retiré.`, ephemeral: true });
        } else {
          await interaction.reply({ content: 'Index invalide.', ephemeral: true });
        }
        return;
      }

      if (action === 'gestion' && parts[0] === 'select') {
        const userId = parts[1];
        const selectedType = interaction.values[0];
        const db = getDb();

        const member = await interaction.guild.members.fetch(userId).catch(() => null);
        if (!member) {
          await interaction.reply({ content: 'Membre introuvable.', ephemeral: true });
          return;
        }

        const allGestionRoles = [
          ...(db.gestions?.staff || []),
          ...(db.gestions?.abus || []),
          ...(db.gestions?.animateur || []),
        ];
        for (const roleId of allGestionRoles) {
          if (member.roles.cache.has(roleId)) {
            await member.roles.remove(roleId).catch(() => {});
          }
        }

        const rolesToAdd = db.gestions?.[selectedType] || [];
        for (const roleId of rolesToAdd) {
          await member.roles.add(roleId).catch(() => {});
        }

        const labelMap = { staff: 'Gestion Staff', abus: 'Gestion Abus', animateur: 'Animateur' };
        const label = labelMap[selectedType] || selectedType;

        const target = await client.users.fetch(userId).catch(() => null);
        const confirmationMsg = `<@${userId}> a été placé dans **${label}**. Rôles appliqués : ${rolesToAdd.map(r => `<@&${r}>`).join(', ') || 'Aucun'}`;
        const result = buildGestionEmbed(target, db, confirmationMsg);

        await interaction.update({
          components: result.components,
          flags: result.flags,
        });
        return;
      }
    }
  }
};
