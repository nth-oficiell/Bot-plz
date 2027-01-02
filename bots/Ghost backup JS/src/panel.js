const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');
const ui = require('./ui');
const { MODULES } = require('./modules');

const text = s => new TextDisplayBuilder().setContent(s);
const sep = c => c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));

// Panneau de choix des modules : menu déroulant multiple, modules actifs, bouton de création
function panelPayload(selected, { ephemeral = false, edit = false, disabled = false, cooldownMin = 25 } = {}) {
  const sel = new Set(selected);
  const c = new ContainerBuilder();

  c.addTextDisplayComponents(text('## Nouvelle sauvegarde\nChoisis ce que la sauvegarde doit contenir.'));
  c.addTextDisplayComponents(text([
    '-# À la restauration, ce qui est coché est d’abord effacé du serveur (les salons, par exemple).',
    `-# Une sauvegarde toutes les ${cooldownMin} min.`
  ].join('\n')));
  sep(c);

  c.addTextDisplayComponents(text(`**Contenu de la sauvegarde :** ${sel.size ? `${sel.size} sur ${MODULES.length}` : '*à choisir*'}`));
  const menu = new StringSelectMenuBuilder()
    .setCustomId('backup_modules')
    .setPlaceholder('Choisis quoi sauvegarder')
    .setMinValues(0)
    .setMaxValues(MODULES.length)
    .setDisabled(disabled)
    .addOptions(MODULES.map(m => ({
      label: m.label,
      value: m.key,
      description: m.description,
      default: sel.has(m.key)
    })));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(menu));
  sep(c);

  const back = new ButtonBuilder()
    .setCustomId('backup_back')
    .setLabel('Retour')
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(disabled);
  const create = new ButtonBuilder()
    .setCustomId('backup_create')
    .setLabel('Créer la sauvegarde')
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(disabled || sel.size === 0);
  c.addActionRowComponents(new ActionRowBuilder().addComponents(back, create));

  sep(c);
  c.addTextDisplayComponents(text(`-# ${ui.FOOTER}`));

  const flags = MessageFlags.IsComponentsV2 | (ephemeral && !edit ? MessageFlags.Ephemeral : 0);
  return { components: [c], flags, allowedMentions: { parse: [] } };
}

// Progression : chaque module passe de chargement à validé (ou avertissement s'il a échoué)
function progressPayload(selected, done) {
  const lines = MODULES
    .filter(m => selected.includes(m.key))
    .map(m => {
      const st = done.get(m.key);
      return `**${m.label} :** ${st === undefined ? '*en cours*' : st ? 'fait' : 'pas sauvegardé'}`;
    });
  return ui.payload({
    title: 'Sauvegarde en cours',
    body: ['Patiente pendant la création de ta sauvegarde.', lines.join('\n')],
    edit: true
  });
}

module.exports = { panelPayload, progressPayload };
