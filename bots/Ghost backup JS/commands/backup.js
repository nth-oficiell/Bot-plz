const {
  SlashCommandBuilder, PermissionFlagsBits: P, MessageFlags, AttachmentBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');
const store = require('../src/store');
const backupLib = require('../src/backup');
const ui = require('../src/ui');

const { LOADING, CHECK, TITLE, TRASH, WARN, ERROR } = ui;
const MODULES = ['Rôles', 'Catégories', 'Salons'];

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
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await i.editReply(ui.payload({
          title: `${LOADING} Sauvegarde en cours`,
          body: `Merci de patienter pendant la création de ta sauvegarde.\n\n**Modules :**\n${MODULES.map(m => `- ${m} : ${LOADING}`).join('\n')}`,
          edit: true
        }));
      } catch {}
      try {
        const data = backupLib.captureGuild(i.guild);
        const name = store.cleanName(i.options.getString('nom'), defaultName());
        const rec = store.create(i.guild.id, { name, createdBy: i.user.id, data, guildName: i.guild.name });
        const body = [
          `**Modules :**`,
          ...MODULES.map(m => `- ${m} : ${CHECK}`),
          '',
          `**ID :** ${rec.id}`,
          `**Nom :** ${rec.name}`,
          `**Rôles :** ${data.roles.length}`,
          `**Catégories :** ${data.categories.length}`,
          `**Salons :** ${data.channels.length}`,
          `**Date :** ${fmtDate(rec.createdAt)}`,
          '',
          `Restauration : \`/backup restaurer id:${rec.id} confirmer:true\``
        ].join('\n');
        return i.editReply(ui.payload({ title: `${CHECK} Sauvegarde terminée`, body, edit: true }));
      } catch (e) {
        return i.editReply(ui.payload({ title: `${ERROR} Erreur`, body: e.message || 'Impossible de créer la sauvegarde.', edit: true }));
      }
    }

    if (sub === 'lister') {
      const list = store.list(i.guild.id);
      if (!list.length) {
        return i.reply(ui.payload({
          title: `${TITLE} Tes sauvegardes (0/${store.MAX_BACKUPS})`,
          body: "Tu n'as aucune sauvegarde.\n\nCrée une sauvegarde avec `/backup creer`.",
          rows: [emptyListRow()],
          ephemeral: true
        }));
      }
      const lines = list.map(b => `**#${b.id}** · ${b.name}\n-# ${fmtDate(b.createdAt)} · ${b.roles} rôle(s) · ${b.categories} catégorie(s) · ${b.channels} salon(s)`);
      return i.reply(ui.payload({
        title: `${TITLE} Sauvegardes (${list.length}/${store.MAX_BACKUPS})`,
        body: lines.join('\n').slice(0, 3900),
        ephemeral: true
      }));
    }

    if (sub === 'info') {
      const rec = store.get(i.guild.id, i.options.getString('id', true));
      if (!rec) return i.reply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable.', ephemeral: true }));
      const s = store.summarize(rec);
      const body = [
        `**ID :** ${s.id}`,
        `**Nom :** ${s.name}`,
        `**Serveur :** ${s.guildName || i.guild.name}`,
        `**Créée par :** ${s.createdBy ? `<@${s.createdBy}>` : 'Inconnu'}`,
        `**Date :** ${fmtDate(s.createdAt)}`,
        `**Contenu :** ${s.roles} rôle(s), ${s.categories} catégorie(s), ${s.channels} salon(s)`
      ].join('\n');
      return i.reply(ui.payload({ title: `${TITLE} Sauvegarde #${s.id}`, body, ephemeral: true }));
    }

    if (sub === 'restaurer') {
      const id = i.options.getString('id', true);
      const confirmer = i.options.getBoolean('confirmer');
      if (!confirmer) {
        return i.reply(ui.payload({
          title: `${WARN} Restauration annulée`,
          body: 'Mets `confirmer` à `true` pour lancer la restauration.',
          ephemeral: true
        }));
      }
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const rec = store.get(i.guild.id, id);
      if (!rec) return i.editReply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable.', edit: true }));
      try { await i.editReply(ui.payload({
        title: `${LOADING} Restauration en cours`,
        body: `**Sauvegarde :** #${rec.id} · ${rec.name}\nSuppression des rôles et salons, puis recréation complète...`,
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
      }
    }

    if (sub === 'supprimer') {
      const rec = store.remove(i.guild.id, i.options.getString('id', true));
      if (!rec) return i.reply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable.', ephemeral: true }));
      return i.reply(ui.payload({
        title: `${TRASH} Sauvegarde supprimée`,
        body: `La sauvegarde **#${rec.id}** · ${rec.name} a été supprimée.`,
        ephemeral: true
      }));
    }

    if (sub === 'exporter') {
      const rec = store.get(i.guild.id, i.options.getString('id', true));
      if (!rec) return i.reply(ui.payload({ title: `${WARN} Introuvable`, body: 'Sauvegarde introuvable.', ephemeral: true }));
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
      return i.reply({
        content: `Sauvegarde #${rec.id} exportée.`,
        files: [new AttachmentBuilder(buffer, { name: `backup-${rec.id}-${slug(rec.name)}.json` })],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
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
        const rec = store.create(i.guild.id, { name, createdBy: i.user.id, data, guildName: i.guild.name });
        const body = [
          `**ID :** ${rec.id}`,
          `**Nom :** ${rec.name}`,
          `**Rôles :** ${data.roles.length}`,
          `**Catégories :** ${data.categories.length}`,
          `**Salons :** ${data.channels.length}`,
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
      const choices = store.list(i.guildId)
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
