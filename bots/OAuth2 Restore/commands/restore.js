const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const fs = require('fs');
const path = require('path');
const botconfig = require('../src/botconfig');
const store = require('../src/store');
const { ready, getValidToken, addMember, explainError } = require('../src/oauth');
const { giveVerifyRole, roleFor } = require('../src/roles');
const { container, GREEN, RED } = require('../src/ui');

// Le propriétaire du bot et les owners ajoutés avec /owner add (data/owners.json).
function isOwner(userId, sub) {
  let extra = [];
  try { const r = JSON.parse(fs.readFileSync(path.join(botconfig.dataDir(), 'owners.json'), 'utf8')); extra = Array.isArray(r) ? r : r.owners || []; } catch {}
  return [sub?.ownerId, botconfig.get().ownerId, ...extra].filter(Boolean).map(String).includes(String(userId));
}

// Deux restaurations en même temps usaient deux fois le même jeton : Discord refuse la seconde.
const running = new Set();

module.exports = {
  data: new SlashCommandBuilder()
    .setName('restore')
    .setDescription('Rajouter les membres sauvegardés sur ce serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(o => o.setName('membre').setDescription('Membre à rajouter (tous les membres par défaut)').setRequired(false)),

  execute: async (i, client, sub) => {
    if (!i.guild || !i.guildId) {
      return i.reply(container({ title: 'Serveur requis', color: RED, body: "Cette commande s'utilise uniquement dans un serveur." }));
    }
    if (!isOwner(i.user.id, sub)) {
      const no = container({ title: 'Réservé au propriétaire', color: RED, body: 'Seuls le propriétaire du bot et ses owners (`/owner`) peuvent rajouter les membres sauvegardés.' });
      return i.reply({ ...no, flags: no.flags | MessageFlags.Ephemeral });
    }
    const cfg = botconfig.get();
    const appId = client?.user?.id || i.client?.user?.id || '';
    const err = ready(cfg, appId);
    if (err) return i.reply(container({ title: 'Configuration requise', color: RED, body: err }));

    const roleId = roleFor(client || i.client, cfg, i.guildId);
    const perms = i.appPermissions ?? i.guild?.members?.me?.permissions;
    if (perms && !perms.has(PermissionFlagsBits.CreateInstantInvite)) {
      return i.reply(container({
        title: 'Permission manquante', color: RED,
        body: "Le bot doit avoir la permission **Créer une invitation** sur ce serveur pour pouvoir rajouter des membres. Réinvite-le avec la permission Administrateur ou Créer une invitation." + (roleId ? " Pour attribuer le rôle de vérification (verifyRoleId), il a aussi besoin de la permission **Gérer les rôles** et son rôle doit être au-dessus du rôle à donner." : '')
      }));
    }

    const target = i.options.getUser('membre');
    const rows = target ? [store.get(target.id)].filter(Boolean) : store.all();
    if (target && !rows.length) {
      return i.reply(container({ title: 'Membre introuvable', color: RED, body: "Ce membre n'est pas dans la liste des membres sauvegardés." }));
    }
    if (!rows.length) {
      return i.reply(container({
        title: 'Aucun membre sauvegardé', color: RED,
        body: "Personne n'a encore utilisé `/verify`. Le bot ne peut rajouter que les membres qui ont autorisé l'application."
      }));
    }

    if (running.has(appId)) {
      const busy = container({ title: 'Déjà en cours', body: 'Une restauration est déjà en cours, attends son résultat.' });
      return i.reply({ ...busy, flags: busy.flags | MessageFlags.Ephemeral });
    }
    running.add(appId);
    try {
      await restore(i, client, cfg, appId, roleId, rows);
    } finally {
      running.delete(appId);
    }
  }
};

async function restore(i, client, cfg, appId, roleId, rows) {
  await i.deferReply();
  try {
    await i.editReply(container({ title: 'Restauration en cours', body: `Traitement de **${rows.length}** membre${rows.length > 1 ? 's' : ''}...` }));
  } catch {}

  let added = 0, already = 0, failed = 0, processed = 0, roled = 0, roleFailed = 0;
  const reasons = new Map();
  const bot = client || i.client;
  for (const listed of rows) {
    processed++;
    // Relu à chaque tour : un /forget ou un nouveau /verify pendant la restauration compte.
    const row = store.get(listed.user_id);
    if (!row) continue;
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
      if (roleId) {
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
        await i.editReply(container({ title: 'Restauration en cours', body: `**${processed}/${rows.length}** membres traités...` }));
      } catch {}
    }
  }

  let why = null;
  const lines = [
    `**Ajoutés :** ${added}`,
    `**Déjà présents :** ${already}`,
    `**Échecs :** ${failed}`,
  ];
  if (roleId) {
    lines.push(`**Rôle de vérification attribué :** ${roled}`);
    if (roleFailed) lines.push(`**Rôles non attribués :** ${roleFailed}`);
  }
  if (reasons.size) {
    why = ['**Raisons des échecs**', ...[...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `· ${n} : ${k}`)].join('\n');
  }
  const done = container({ title: 'Restauration terminée', color: failed ? undefined : GREEN, body: [lines.join('\n'), why] });
  // Après 15 minutes, Discord ne laisse plus modifier la réponse : le résultat part dans le salon.
  return i.editReply(done).catch(() => i.channel?.send(done));
}
