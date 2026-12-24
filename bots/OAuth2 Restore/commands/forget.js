const { SlashCommandBuilder } = require('discord.js');
const store = require('../src/store');
const { container, GREEN } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('forget')
    .setDescription('Supprimer tes données du bot'),
  execute: async i => {
    const had = !!store.get(i.user.id);
    store.remove(i.user.id);
    return i.reply(container({
      title: had ? 'Données supprimées' : 'Aucune donnée',
      color: had ? GREEN : undefined,
      body: had
        ? "Ton autorisation et tes données ont été supprimées. Le bot ne pourra plus te rajouter à un serveur. Tu peux te reconnecter avec `/verify`."
        : "Aucune donnée n'est enregistrée pour ton compte. Tu peux autoriser le bot avec `/verify`."
    }));
  }
};
