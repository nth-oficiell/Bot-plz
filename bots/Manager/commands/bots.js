const { SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const store = require('../src/store');
const runner = require('../src/runner');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bots')
    .setDescription('Lister les bots donnés par ce manager')
    .addUserOption(o => o
      .setName('membre')
      .setDescription('Filtrer par membre')
      .setRequired(false)),

  async execute(i) {
    return show(i, i.options.getUser('membre')?.id, 0);
  },

  // Boutons « Précédent » et « Suivant ».
  page: (i, member, page) => show(i, member, page, true)
};

function show(i, member, page, edit = false) {
  const cfg = botconfig.get();
  const send = opts => (edit ? i.update(ui.payload({ ...opts, edit })) : i.reply(ui.payload({ ...opts, ephemeral: true })));
  if (cfg.ownerId && i.user.id !== cfg.ownerId) {
    return send({ title: 'Accès refusé', body: 'Seul le propriétaire de ce manager peut voir tous les bots donnés.' });
  }
  const subs = store.list()
    .filter(s => !member || s.ownerId === member)
    .sort((a, b) => b.id - a.id);
  if (!subs.length) {
    return send({ title: 'Bots donnés', body: member ? `Aucun bot donné à <@${member}>.` : "Aucun bot donné pour le moment. Utilise `/donner` pour en donner un." });
  }
  const lines = subs.map(s => {
    const running = runner.isRunning(s.id);
    const expired = Number(s.expiresAt) && Number(s.expiresAt) <= Date.now();
    const state = expired ? 'expiré' : running ? 'en ligne' : s.token ? 'arrêté' : 'sans token';
    return `**#${s.id} ${s.product}** : <@${s.ownerId}>\n-# ${s.name ?? 'sans nom'}, ${state}, expire <t:${Math.floor((Number(s.expiresAt) || Date.now()) / 1000)}:R>`;
  });
  const t = ui.pages(lines, page, p => `mgr_page:bots:${member || ''}:${p}`);
  return send({ title: `Bots donnés (${subs.length})`, body: t.text, rows: t.rows });
}
