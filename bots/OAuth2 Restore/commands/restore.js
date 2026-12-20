const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const botconfig = require('../src/botconfig');
const store = require('../src/store');
const { ready, getValidToken, addMember, explainError } = require('../src/oauth');
const { giveVerifyRole } = require('../src/roles');
const { container } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('restore')
    .setDescription('Rajouter les membres sauvegardes sur ce serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(o => o.setName('membre').setDescription('Membre a rajouter (tous les membres par defaut)').setRequired(false)),

  execute: async (i, client, sub) => {
    if (!i.guild || !i.guildId) {
      return i.reply(container({ title: 'Serveur requis', body: "Cette commande s'utilise uniquement dans un serveur." }));
    }
    const cfg = botconfig.get();
    const appId = client?.user?.id || i.client?.user?.id || '';
    const err = ready(cfg, appId);
    if (err) return i.reply(container({ title: 'Configuration requise', body: err }));

    const perms = i.appPermissions ?? i.guild?.members?.me?.permissions;
    if (perms && !perms.has(PermissionFlagsBits.CreateInstantInvite)) {
      return i.reply(container({
        title: 'Permission manquante',
        body: "Le bot doit avoir la permission **Creer une invitation** sur ce serveur pour pouvoir rajouter des membres. Reinvite-le avec la permission Administrateur ou Creer une invitation." + (cfg.verifyRoleId ? " Pour attribuer le role de verification (verifyRoleId), il a aussi besoin de la permission **Gerer les roles** et son role doit etre au-dessus du role a donner." : '')
      }));
    }

    const target = i.options.getUser('membre');
    const rows = target ? [store.get(target.id)].filter(Boolean) : store.all();
    if (target && !rows.length) {
      return i.reply(container({ title: 'Membre introuvable', body: "Ce membre n'est pas dans la liste des membres sauvegardes." }));
    }
    if (!rows.length) {
      return i.reply(container({
        title: 'Aucun membre sauvegarde',
        body: "Personne n'a encore utilise `/verify`. Le bot ne peut rajouter que les membres qui ont autorise l'application."
      }));
    }

    await i.deferReply();
    try {
      await i.editReply(container({ title: 'Restauration en cours', body: `Traitement de **${rows.length}** membre${rows.length > 1 ? 's' : ''}...` }));
    } catch {}

    let added = 0, already = 0, failed = 0, processed = 0, roled = 0, roleFailed = 0;
    const reasons = new Map();
    const bot = client || i.client;
    for (const row of rows) {
      processed++;
      const tok = await getValidToken(cfg, row, appId);
      if (!tok.ok) {
        failed++;
        const key = explainError(0, tok.error);
        reasons.set(key, (reasons.get(key) || 0) + 1);
        continue;
      }
      const res = await addMember(cfg, i.guildId, row.user_id, tok.token);
      if (res.status === 201 || res.status === 204) {
        if (res.status === 201) added++;
        else already++;
        if (cfg.verifyRoleId) {
          try {
            const role = await giveVerifyRole(bot, cfg, i.guild, row.user_id);
            if (role.ok) roled++;
            else if (!role.skipped) roleFailed++;
          } catch (e) {
            roleFailed++;
            console.warn('[oauth2-restore] role de verification :', e.message);
          }
        }
      } else {
        failed++;
        const key = explainError(res.code, res.error);
        reasons.set(key, (reasons.get(key) || 0) + 1);
      }
      if (rows.length > 30 && processed % 25 === 0) {
        try {
          await i.editReply(container({ title: 'Restauration en cours', body: `**${processed}/${rows.length}** membres traites...` }));
        } catch {}
      }
    }

    const lines = [
      `**Ajoutes :** ${added}`,
      `**Deja presents :** ${already}`,
      `**Echecs :** ${failed}`,
    ];
    if (cfg.verifyRoleId) {
      lines.push(`**Role de verification attribue :** ${roled}`);
      if (roleFailed) lines.push(`**Roles non attribues :** ${roleFailed}`);
    }
    if (reasons.size) {
      lines.push('', '**Raisons des echecs :**', ...[...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `- ${n} : ${k}`));
    }
    return i.editReply(container({ title: 'Restauration terminee', body: lines.join('\n') }));
  }
};
