const {
  SlashCommandBuilder, ModalBuilder, LabelBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder().setName('avis').setDescription('Permet d\'envoyer un avis sur le service'),
  execute: i => i.showModal(
    new ModalBuilder()
      .setCustomId('avis_modal')
      .setTitle('Donner votre avis')
      .addLabelComponents(
        new LabelBuilder().setLabel('Note').setStringSelectMenuComponent(
          new StringSelectMenuBuilder().setCustomId('note').addOptions([5, 4, 3, 2, 1].map(n => ({ label: `${n}/5`, value: String(n), default: n === 5 })))
        ),
        new LabelBuilder().setLabel('Votre avis').setTextInputComponent(
          new TextInputBuilder().setCustomId('text').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000)
        )
      )
  )
};
