const { SlashCommandBuilder } = require('discord.js');
const store = require('../src/store');
const { container } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('forget')
    .setDescription('Supprimer tes donnees du bot'),
  execute: async i => {
    const had = !!store.get(i.user.id);
    store.remove(i.user.id);
    return i.reply(container({
      title: had ? 'Donnees supprimees' : 'Aucune donnee',
      body: had
        ? "Ton autorisation et tes donnees ont ete supprimees. Le bot ne pourra plus te rajouter a un serveur. Tu peux te reconnecter avec `/verify`."
        : "Aucune donnee n'est enregistree pour ton compte. Tu peux autoriser le bot avec `/verify`."
    }));
  }
};
