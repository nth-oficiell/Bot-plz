const {
  SlashCommandBuilder, PermissionFlagsBits: P, MessageFlags, AttachmentBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');
const store = require('../src/store');
const botconfig = require('../src/botconfig');
const backupLib = require('../src/backup');
const { compare } = require('../src/compare');
const ui = require('../src/ui');
const panel = require('../src/panel');
const { MODULES, labelOf } = require('../src/modules');
const { helpPayload } = require('./help');

const { LOADING, CHECK, TITLE, TRASH, WARN, ERROR } = ui;
const ALL_KEYS = MODULES.map(m => m.key);
// Serveurs en cours de restauration : deux en même temps supprimaient les salons l'une de l'autre.
const restoring = new Set();

// Lignes de contenu d'une sauvegarde (seulement les modules présents)
function contentLines(s) {
  const has = k => s.modules.includes(k);
  const out = [`**Modules :** ${MODULES.filter(m => has(m.key)).map(m => m.label).join(', ') || 'Aucun'}`];
  const counts = [];
  if (has('roles')) counts.push(`${s.roles} rôle(s)`);
  if (has('categories')) counts.push(`${s.categories} catégorie(s)`);
  if (has('channels')) counts.push(`${s.channels} salon(s)`);
  if (has('members')) counts.push(`${s.members} membre(s) avec rôles`);
  if (has('bans')) counts.push(`${s.bans} banni(s)`);
  if (has('emojis')) counts.push(`${s.emojis} émoji(s)`);
  if (has('stickers')) counts.push(`${s.stickers} sticker(s)`);
  if (has('messages')) counts.push(`${s.messages} message(s) · ${s.posts} post(s) de forum`);
  if (counts.length) out.push(`**Contenu :** ${counts.join(', ')}`);
  return out;
}
const fmtSize = bytes => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} Mo` : `${(bytes / 1024).toFixed(2)} Ko`);

// Ligne de boutons désactivée (pagination + recherche) affichée quand il n'y a aucune sauvegarde
const emptyListRow = () => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('backup_list_prev').setLabel('‹').setStyle(ButtonStyle.Secondary).setDisabled(true),
  new ButtonBuilder().setCustomId('backup_list_page').setLabel('1/1').setStyle(ButtonStyle.Secondary).setDisabled(true),
  new ButtonBuilder().setCustomId('backup_list_next').setLabel('›').setStyle(ButtonStyle.Secondary).setDisabled(true),
  new ButtonBuilder().setCustomId('backup_list_search').setLabel('Rechercher').setStyle(ButtonStyle.Success).setDisabled(true)
);

const canManage = i => !!(i.member?.permissions?.has(P.Administrator) || i.member?.permissions?.has(P.ManageGuild));
const deny = i => i.reply(ui.payload({
  title: `${ERROR} Accès refusé`,
  body: "Tu n'as pas la permission d'utiliser cette commande. Permission requise : Gérer le serveur.",
  ephemeral: true
}));
const fmtDate = ts => `<t:${Math.floor((Number(ts) || Date.now()) / 1000)}:F>`;
const defaultName = () => `Sauvegarde ${new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' })}`.slice(0, 60);
const slug = name => String(name || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'sauvegarde';

function backupOption(option, description = 'Sauvegarde') {
  return option.setName('id').setDescription(description).setRequired(true).setAutocomplete(true);
}

const backupCommand = {
  data: new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Sauvegarder et restaurer la structure du serveur')
    .setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(sc => sc.setName('creer')
      .setDescription('Créer une sauvegarde du serveur')
      .addStringOption(o => o.setName('nom').setDescription('Nom de la sauvegarde').setMaxLength(60).setRequired(false)))
    .addSubcommand(sc => sc.setName('lister')
      .setDescription('Lister les sauvegardes du serveur'))
    .addSubcommand(sc => sc.setName('info')
      .setDescription("Afficher les détails d'une sauvegarde")
      .addStringOption(o => backupOption(o, 'Sauvegarde à afficher')))
    .addSubcommand(sc => sc.setName('comparer')
      .setDescription('Voir ce qui changerait avant de restaurer, sans rien modifier')
      .addStringOption(o => backupOption(o, 'Sauvegarde à comparer avec ce serveur')))
    .addSubcommand(sc => sc.setName('restaurer')
      .setDescription('Supprimer les rôles et salons actuels puis tout recréer depuis la sauvegarde')
      .addStringOption(o => backupOption(o, 'Sauvegarde à restaurer'))
      .addBooleanOption(o => o.setName('confirmer').setDescription('Confirmer la restauration').setRequired(true)))
    .addSubcommand(sc => sc.setName('supprimer')
      .setDescription('Supprimer une sauvegarde')
      .addStringOption(o => backupOption(o, 'Sauvegarde à supprimer')))
    .addSubcommand(sc => sc.setName('exporter')
      .setDescription('Exporter une sauvegarde en fichier JSON')
      .addStringOption(o => backupOption(o, 'Sauvegarde à exporter')))
    .addSubcommand(sc => sc.setName('importer')
      .setDescription('Importer une sauvegarde depuis un fichier JSON')
      .addAttachmentOption(o => o.setName('fichier').setDescription('Fichier JSON de sauvegarde').setRequired(true))
      .addStringOption(o => o.setName('nom').setDescription('Nom de la sauvegarde').setMaxLength(60).setRequired(false))),

  async execute(i) {
    if (!i.guild) {
      return i.reply(ui.payload({ title: `${WARN} Serveur requis`, body: 'Cette commande fonctionne seulement dans un serveur.', ephemeral: true }));
    }
    if (!canManage(i)) return deny(i);
    const sub = i.options.getSubcommand();

    if (sub === 'creer') {
      const name = store.cleanName(i.options.getString('nom'), defaultName());
      const preset = botconfig.get().backupModules;
      let selected = Array.isArray(preset) ? ALL_KEYS.filter(k => preset.includes(k)) : [...ALL_KEYS];
      const cooldownMin = Math.round(store.COOLDOWN_MS / 60000);
      await i.reply(panel.panelPayload(selected, { ephemeral: true, cooldownMin }));
      let msg;
      try { msg = await i.fetchReply(); } catch { return; }

      const collector = msg.createMessageComponentCollector({
        time: 10 * 60 * 1000,
        filter: ci => ci.user.id === i.user.id
      });

      collector.on('collect', async ci => {
        try {
          if (ci.customId === 'backup_modules' && ci.isStringSelectMenu()) {
            selected = ALL_KEYS.filter(k => ci.values.includes(k));
            return await ci.update(panel.panelPayload(selected, { edit: true, cooldownMin }));
          }

          if (ci.customId === 'backup_back') {
            collector.stop('back');
            return await ci.update(helpPayload({ edit: true, user: i.client?.user }));
          }

          if (ci.customId === 'backup_create') {
            if (!selected.length) return await ci.deferUpdate();
            const left = store.cooldownLeft(i.user.id);
            if (left > 0) {
              return await ci.reply(ui.payload({
                title: `${WARN} Patiente un peu`,
                body: `Une sauvegarde a été créée récemment. Tu pourras en créer une nouvelle <t:${Math.ceil((Date.now() + left) / 1000)}:R>.`,
                ephemeral: true
              }));
            }
            collector.stop('create');
            const started = Date.now();
            const done = new Map();
            await ci.update(panel.progressPayload(selected, done));
            try {
              const res = await backupLib.captureGuild(i.guild, selected, async (key, ok) => {
                done.set(key, ok);
                try { await ci.editReply(panel.progressPayload(selected, done)); } catch {}
              });
              if (!res.data.modules.length) {
                const why = Object.entries(res.errors).map(([k, m]) => `- ${labelOf(k)} : ${m}`).join('\n');
                return await ci.editReply(ui.payload({
                  title: `${ERROR} Sauvegarde impossible`,
                  body: `Aucun module n'a pu être sauvegardé.\n\n${why}`.slice(0, 3900),
                  edit: true
                }));
              }
              const rec = store.create(i.user.id, { name, createdBy: i.user.id, data: res.data, guildName: i.guild.name, cooldown: true });
              const size = Buffer.byteLength(JSON.stringify(res.data));
              const lines = MODULES
                .filter(m => selected.includes(m.key))
                .map(m => `- ${m.label} : ${res.status[m.key] ? CHECK : WARN}`);
              const body = [
                '**Modules actifs :**',
                ...lines,
                '',
                '### Données de la sauvegarde',
                `- **ID :** ${rec.id}`,
                `- **Nom :** ${rec.name}`,
                `- **Date de création :** ${fmtDate(rec.createdAt)}`,
                `- **Taille :** ${fmtSize(size)}`,
                `- **Durée :** ${((Date.now() - started) / 1000).toFixed(2)}s`
              ];
              const failed = Object.entries(res.errors);
              if (failed.length) {
                body.push('', `**Modules non sauvegardés (${failed.length}) :**`, ...failed.map(([k, m]) => `- ${labelOf(k)} : ${m}`));
              }
              body.push('', `Restauration : \`/backup restaurer id:${rec.id} confirmer:true\``);
              return await ci.editReply(ui.payload({
                title: `${CHECK} Sauvegarde terminée`,
                body: body.join('\n').slice(0, 3900),
                edit: true
              }));
            } catch (e) {
              return await ci.editReply(ui.payload({ title: `${ERROR} Erreur`, body: e.message || 'Impossible de créer la sauvegarde.', edit: true }));
            }
          }
        } catch {}
      });

      collector.on('end', async (_c, reason) => {
        if (reason !== 'time') return;
        try { await i.editReply(panel.panelPayload(selected, { edit: true, disabled: true, cooldownMin })); } catch {}
      });
      return;
    }

    if (sub === 'lister') {
      const list = store.list(i.user.id);
      if (!list.length) {
        return i.reply(ui.payload({
          title: `${TITLE} Tes sauvegardes (0/${store.MAX_BACKUPS})`,
          body: "Tu n'as aucune sauvegarde.\n\nCrée une sauvegarde avec `/backup creer`.",
          rows: [emptyListRow()],
          ephemeral: true
        }));
      }
      const lines = list.map(b => `**#${b.id}** · ${b.name}\n-# ${fmtDate(b.createdAt)} · ${b.roles} rôle(s) · ${b.categories} catégorie(s) · ${b.channels} salon(s)${b.modules?.includes('messages') ? ` · ${b.messages} message(s)` : ''}`);
      return i.reply(ui.payload({
        title: `${TITLE} Sauvegardes (${list.length}/${store.MAX_BACKUPS})`,
        body: lines.join('\n').slice(0, 3900),
        ephemeral: true
      }));
    }

    if (sub === 'info') {
      const rec = store.get(i.user.id, i.options.getString('id', true));
      if (!rec) return i.reply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable dans tes sauvegardes.', ephemeral: true }));
      const s = store.summarize(rec);
      const body = [
        `**ID :** ${s.id}`,
        `**Nom :** ${s.name}`,
        `**Serveur d'origine :** ${s.guildName || 'Inconnu'}`,
        `**Créée par :** ${s.createdBy ? `<@${s.createdBy}>` : 'Inconnu'}`,
        `**Date :** ${fmtDate(s.createdAt)}`
      ].join('\n');
      return i.reply(ui.payload({ title: `${TITLE} Sauvegarde #${s.id}`, body: [body, contentLines(s).join('\n')], ephemeral: true }));
    }

    if (sub === 'comparer') {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const rec = store.get(i.user.id, i.options.getString('id', true));
      if (!rec) return i.editReply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable dans tes sauvegardes.', edit: true }));
      try {
        const r = await compare(i.guild, rec.data);
        const failed = Object.keys(r.errors).map(labelOf);
        const part = (title, lines) => (lines.length ? `### ${title}\n${lines.join('\n')}`.slice(0, 1050) : null);
        return i.editReply(ui.payload({
          title: `${TITLE} Comparaison avec #${rec.id}`,
          desc: `**${rec.name}**, faite le ${fmtDate(rec.createdAt)}`,
          body: [
            r.same && 'La structure du serveur est la même que dans la sauvegarde.',
            part('Reviendrait', r.back),
            part('Disparaîtrait', r.lost),
            part('Redeviendrait comme avant', r.changed),
            r.wipes && `**Attention :** restaurer supprime puis recrée tous les salons. ${r.keepsMessages ? 'Seuls les messages de la sauvegarde reviennent, les autres sont perdus.' : 'Leurs messages sont perdus.'}`,
            [failed.length && `-# Pas pu comparer : ${failed.join(', ')}.`, `-# Rien n'a été modifié. Pour restaurer : \`/backup restaurer id:${rec.id} confirmer:true\``].filter(Boolean).join('\n'),
          ],
          edit: true
        }));
      } catch (e) {
        return i.editReply(ui.payload({ title: `${ERROR} Comparaison impossible`, body: globalThis.__glowWhy?.(e) || e.message || 'Réessaie dans un instant.', edit: true }));
      }
    }

    if (sub === 'restaurer') {
      const id = i.options.getString('id', true);
      const confirmer = i.options.getBoolean('confirmer');
      if (!confirmer) {
        return i.reply(ui.payload({
          title: `${WARN} Restauration annulée`,
          body: 'Mets `confirmer` à `true` pour lancer la restauration.\nPour voir avant ce qui changerait : `/backup comparer`.',
          ephemeral: true
        }));
      }
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const rec = store.get(i.user.id, id);
      if (!rec) return i.editReply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable dans tes sauvegardes.', edit: true }));
      if (restoring.has(i.guild.id)) return i.editReply(ui.payload({ title: `${WARN} Déjà en cours`, body: 'Une restauration est déjà en cours sur ce serveur, attends qu’elle se termine.', edit: true }));
      restoring.add(i.guild.id);
      try { await i.editReply(ui.payload({
        title: `${LOADING} Restauration en cours`,
        body: `**Sauvegarde :** #${rec.id} · ${rec.name}\nSuppression de l'existant pour chaque module, puis recréation complète...`,
        edit: true
      })); } catch {}
      try {
        const r = await backupLib.restoreGuild(i.guild, rec.data);
        const lines = [
          `**Sauvegarde :** #${rec.id} · ${rec.name}`,
          `**Supprimés :** ${r.channelsDeleted || 0} salon(s), ${r.categoriesDeleted || 0} catégorie(s), ${r.rolesDeleted || 0} rôle(s)`,
          `**Rôles recréés :** ${r.rolesCreated || 0}`,
          `**Catégories recréées :** ${r.categoriesCreated || 0}`,
          `**Salons recréés :** ${r.channelsCreated || 0}`,
          `**Hiérarchie :** ${r.rolesPositioned || 0} rôle(s), ${r.categoriesPositioned || 0} catégorie(s), ${r.channelsPositioned || 0} salon(s) positionné(s)`,
          `**Permissions :** ${r.permissionsUpdated || 0} salon(s)/catégorie(s) appliquée(s)`
        ];
        const m = store.summarize(rec).modules;
        if (m.includes('members')) lines.push(`**Membres :** ${r.membersRestored || 0} membre(s) retrouvé(s) avec leurs rôles`);
        if (m.includes('bans')) lines.push(`**Bannis :** ${r.bansAdded || 0} bannissement(s) appliqué(s)`);
        if (m.includes('emojis')) lines.push(`**Émojis :** ${r.emojisDeleted || 0} supprimé(s), ${r.emojisCreated || 0} recréé(s)`);
        if (m.includes('stickers')) lines.push(`**Stickers :** ${r.stickersDeleted || 0} supprimé(s), ${r.stickersCreated || 0} recréé(s)`);
        if (m.includes('messages')) lines.push(`**Messages :** ${r.messagesRestored || 0} message(s) restauré(s)${r.postsRestored ? `, ${r.postsRestored} post(s) de forum recréé(s)` : ''}`);
        if (m.includes('settings')) lines.push(`**Paramètres :** ${r.settingsApplied ? 'appliqués' : 'non appliqués'}`);
        if (r.overwritesSkipped) {
          lines.push(`**Permissions ignorées :** ${r.overwritesSkipped} (membre ou rôle absent du serveur)`);
        }
        if (r.errors.length) {
          lines.push('', `**Avertissements (${r.errors.length}) :**`, ...r.errors.slice(0, 8).map(e => `- ${e}`));
        }
        lines.push('', "Les rôles gérés par une intégration et @everyone ne sont pas supprimés.");
        return i.editReply(ui.payload({
          title: r.errors.length ? `${WARN} Restauration terminée avec avertissements` : `${CHECK} Restauration terminée`,
          body: lines.join('\n').slice(0, 3900),
          edit: true
        }));
      } catch (e) {
        return i.editReply(ui.payload({ title: `${ERROR} Erreur`, body: e.message || 'Impossible de restaurer la sauvegarde.', edit: true }));
      } finally {
        restoring.delete(i.guild.id);
      }
    }

    if (sub === 'supprimer') {
      const rec = store.remove(i.user.id, i.options.getString('id', true));
      if (!rec) return i.reply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable dans tes sauvegardes.', ephemeral: true }));
      return i.reply(ui.payload({
        title: `${TRASH} Sauvegarde supprimée`,
        body: `La sauvegarde **#${rec.id}** · ${rec.name} a été supprimée.`,
        ephemeral: true
      }));
    }

    if (sub === 'exporter') {
      const rec = store.get(i.user.id, i.options.getString('id', true));
      if (!rec) return i.reply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable dans tes sauvegardes.', ephemeral: true }));
      const exported = {
        format: 'ghost-backup-js',
        version: 1,
        name: rec.name,
        guildName: rec.guildName || i.guild.name,
        createdAt: rec.createdAt,
        exportedAt: Date.now(),
        data: rec.data
      };
      const buffer = Buffer.from(JSON.stringify(exported, null, 2), 'utf8');
      const fileName = `backup-${rec.id}-${slug(rec.name)}.json`;
      return i.reply({
        ...ui.payload({
          title: `${CHECK} Sauvegarde exportée`,
          body: `**Sauvegarde :** #${rec.id} · ${rec.name}`,
          file: fileName,
          ephemeral: true
        }),
        files: [new AttachmentBuilder(buffer, { name: fileName })]
      });
    }

    if (sub === 'importer') {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const att = i.options.getAttachment('fichier', true);
        if (att.size && att.size > 2_500_000) throw new Error('Fichier trop volumineux (max 2,5 Mo).');
        const res = await fetch(att.url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`Téléchargement impossible (HTTP ${res.status}).`);
        const text = await res.text();
        if (text.length > 3_000_000) throw new Error('Fichier trop volumineux.');
        let parsed;
        try { parsed = JSON.parse(text); } catch { throw new Error('Le fichier ne contient pas un JSON valide.'); }
        const rawData = parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
        const data = backupLib.validateBackup(rawData);
        const fallback = String(att.name || '').replace(/\.json$/i, '') || defaultName();
        const name = store.cleanName(i.options.getString('nom') || parsed?.name || fallback, defaultName());
        const rec = store.create(i.user.id, { name, createdBy: i.user.id, data, guildName: i.guild.name });
        const body = [
          `**ID :** ${rec.id}`,
          `**Nom :** ${rec.name}`,
          ...contentLines(store.summarize(rec)),
          '',
          `Restauration : \`/backup restaurer id:${rec.id} confirmer:true\``
        ].join('\n');
        return i.editReply(ui.payload({ title: `${CHECK} Sauvegarde importée`, body, edit: true }));
      } catch (e) {
        return i.editReply(ui.payload({ title: `${ERROR} Import impossible`, body: e.message || 'Fichier invalide.', edit: true }));
      }
    }

    return i.reply(ui.payload({ title: `${ERROR} Erreur`, body: 'Sous-commande inconnue.', ephemeral: true }));
  },

  async autocomplete(i) {
    try {
      if (!i.guildId || !canManage(i)) return i.respond([]);
      const query = String(i.options.getFocused() || '').toLowerCase();
      const choices = store.list(i.user.id)
        .filter(b => String(b.id) === query || b.name.toLowerCase().includes(query))
        .slice(0, 25)
        .map(b => ({ name: `#${b.id} · ${b.name}`.slice(0, 100), value: String(b.id) }));
      return i.respond(choices);
    } catch {
      try { return await i.respond([]); } catch {}
    }
  }
};

module.exports = backupCommand;
