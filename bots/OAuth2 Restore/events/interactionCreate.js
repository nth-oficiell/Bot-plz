const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const { page } = require('../commands/tuto');

// Menu des étapes de /tuto.
module.exports = {
  name: 'interactionCreate',
  async execute(i) {
    if (!i.isStringSelectMenu?.() || !i.customId.startsWith('tuto:')) return;
    if (i.customId !== `tuto:${i.user.id}`) return i.reply({ components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent('Tape `/tuto` pour avoir ton propre tutoriel.'))], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    return i.update(page(Number(i.values[0]), i.user.id));
  }
};
