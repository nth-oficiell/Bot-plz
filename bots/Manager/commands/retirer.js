const { SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const store = require('../src/store');
const runner = require('../src/runner');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('retirer')
    .setDescription('Retirer un bot donné à un membre')
    .addIntegerOption(o => o
      .setName('id')
      .setDescription('Numéro du bot (voir /bots)')
      .setRequired(true)
      .setAutocomplete(true)),

  autocomplete: i => {
    const cfg = botconfig.get();
    if (cfg.ownerId && i.user.id !== cfg.ownerId) return i.respond([]);
    const q = String(i.options.getFocused() || '').toLowerCase();
    const list = store.list()
      .filter(s => `${s.id} ${s.product} ${s.ownerId} ${s.name ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => b.id - a.id)
      .slice(0, 25)
      .map(s => ({
        name: `#${s.id} · ${s.product} · ${s.ownerId}`.slice(0, 100),
        value: s.id
      }));
    return i.respond(list);
  },

  async execute(i) {
    const cfg = botconfig.get();
    if (cfg.ownerId && i.user.id !== cfg.ownerId) {
      return i.reply(ui.payload({
        title: 'Accès refusé', color: ui.RED,
        body: 'Seul le propriétaire de ce manager peut retirer des bots.',
        ephemeral: true
      }));
    }
    const sub = store.find(i.options.getInteger('id', true));
    if (!sub) {
      return i.reply(ui.payload({ title: 'Introuvable', color: ui.RED, body: 'Aucun bot trouvé avec ce numéro.', ephemeral: true }));
    }
    runner.removeDir(sub.id);
    store.remove(sub.id);
    // Sans attendre le message privé : trop long, Discord annulait la réponse à la commande.
    i.client.users.fetch(sub.ownerId).then(user => user.send(ui.payload({
      title: 'Bot retiré',
      body: `Le bot **${sub.product}** (n°${sub.id}) t'a été retiré par le propriétaire du manager.`
    }))).catch(() => {});
    return i.reply(ui.payload({
      title: 'Bot retiré',
      body: `**${sub.name ?? sub.product}** n°${sub.id} (${sub.product}) retiré à <@${sub.ownerId}>.`,
      ephemeral: true
    }));
  }
};
