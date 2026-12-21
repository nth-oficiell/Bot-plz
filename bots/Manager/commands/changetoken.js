const { SlashCommandBuilder, StringSelectMenuBuilder, ActionRowBuilder } = require('discord.js');
const store = require('../src/store');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('changetoken')
    .setDescription("Enregistrer le token d'un de tes bots"),

  async execute(i) {
    const subs = store.list()
      .filter(s => s.ownerId === i.user.id && !(Number(s.expiresAt) && Number(s.expiresAt) <= Date.now()))
      .sort((a, b) => (a.token ? 1 : 0) - (b.token ? 1 : 0) || a.id - b.id)
      .slice(0, 25);
    if (!subs.length) {
      return i.reply(ui.payload({
        title: 'Changer le token',
        body: "Tu n'as aucun bot actif sur ce manager.",
        ephemeral: true
      }));
    }
    const select = new StringSelectMenuBuilder()
      .setCustomId('mgr_token_select')
      .setPlaceholder('Choisis le bot')
      .addOptions(subs.map(s => ({
        label: `${s.id}) ${s.name ?? 'Non setup'}`.slice(0, 100),
        description: s.product,
        value: String(s.id)
      })));
    return i.reply(ui.payload({
      title: 'Changer le token',
      body: 'Choisis le bot (les bots sans token apparaissent en premier), puis colle le token de ton bot Discord.',
      rows: [new ActionRowBuilder().addComponents(select)],
      ephemeral: true
    }));
  }
};
