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
  const c = new ContainerBuilder().setAccentColor(0x6366F1);

  c.addTextDisplayComponents(text(`## ${ui.TITLE} Module de sauvegarde`));
  c.addTextDisplayComponents(text('> *Dans ce panneau, tu peux créer une sauvegarde avec des réglages précis.*'));
  c.addTextDisplayComponents(text([
    `- ${ui.WARN} Activer un module supprimera tout ce qui lui est associé lors de la restauration (ex. : les salons).`,
    `- Tu peux créer une sauvegarde toutes les ${cooldownMin} min, choisis tes valeurs avec soin.`
  ].join('\n')));
  sep(c);

  c.addTextDisplayComponents(text('### Mes modules sélectionnés'));
  const menu = new StringSelectMenuBuilder()
    .setCustomId('backup_modules')
    .setPlaceholder('Choisis les modules à sauvegarder')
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

  c.addTextDisplayComponents(text(`**Modules actifs : ${sel.size}/${MODULES.length}**`));
  c.addTextDisplayComponents(text(sel.size
    ? `- **${MODULES.filter(m => sel.has(m.key)).map(m => m.label).join(', ')}**`
    : '- **Aucun module sélectionné**'));
  sep(c);

  const back = new ButtonBuilder()
    .setCustomId('backup_back')
    .setStyle(ButtonStyle.Secondary)
    .setEmoji('↩️')
    .setDisabled(disabled);
  const create = new ButtonBuilder()
    .setCustomId('backup_create')
    .setLabel('Créer la sauvegarde')
    .setStyle(ButtonStyle.Primary)
    .setEmoji({ id: '1584335868833955941', name: '857273loading', animated: true })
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
      const icon = st === undefined ? ui.LOADING : st ? ui.CHECK : ui.WARN;
      return `- ${m.label} : ${icon}`;
    });
  return ui.payload({
    title: `${ui.LOADING} Sauvegarde en cours`,
    body: `> *Merci de patienter pendant la création de ta sauvegarde.*\n\n**Modules actifs :**\n${lines.join('\n')}`,
    edit: true
  });
}

module.exports = { panelPayload, progressPayload };
