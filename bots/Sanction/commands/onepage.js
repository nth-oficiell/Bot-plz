const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder } = require('discord.js');
const { card, fit, imageOf } = require('../utils/ui.js');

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

    await interaction.reply(card({
      title: 'Toutes les commandes',
      thumb: imageOf(interaction.client.user),
      body: fit(all.map(c => `· **\`/${c.name}\`** — ${c.description}`)),
      desc: `**${all.length}** commandes`,
    }));
  }
};
