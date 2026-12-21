const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder } = require('discord.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

const SELF = { name: 'onepage', description: 'Afficher toutes les commandes du bot sur une seule page.' };

let cachedCommands = null;
function listCommands() {
  if (cachedCommands) return cachedCommands;
  const out = [];
  for (const file of fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && f !== 'onepage.js').sort()) {
    const loaded = require(path.join(__dirname, file));
    for (const cmd of Array.isArray(loaded) ? loaded : [loaded]) {
      const data = cmd?.data?.toJSON ? cmd.data.toJSON() : cmd?.data;
      const name = data?.name || cmd?.name;
      if (name) out.push({ name, description: cmd?.description || data?.description || '' });
    }
  }
  out.push(SELF);
  cachedCommands = out.sort((a, b) => a.name.localeCompare(b.name));
  return cachedCommands;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('onepage')
    .setDescription(SELF.description),

  async execute(interaction) {
    const all = listCommands();
    const list = all.map(c => `- \`/${c.name}\` : ${c.description}`).join('\n').slice(0, 3400);

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent('## Toutes les commandes')
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`**Commandes :** ${all.length}`)
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(list)
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent('-# © Glow Bots')
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
