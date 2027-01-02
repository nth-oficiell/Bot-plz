const { SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const store = require('../src/store');
const runner = require('../src/runner');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mesbots')
    .setDescription("Afficher les bots qui t'ont été donnés sur ce manager")
    .addUserOption(o => o
      .setName('membre')
      .setDescription("Voir les bots d'un autre membre (propriétaire du manager)")
      .setRequired(false)),

  async execute(i) {
    return show(i, i.options.getUser('membre') || i.user, 0);
  },

  // Boutons « Précédent » et « Suivant ».
  page: async (i, id, page) => show(i, id === i.user.id ? i.user : await i.client.users.fetch(id).catch(() => ({ id, username: id })), page, true)
};

function show(i, target, page, edit = false) {
  const cfg = botconfig.get();
  const send = opts => (edit ? i.update(ui.payload({ ...opts, edit })) : i.reply(ui.payload({ ...opts, ephemeral: true })));
  const isSelf = target.id === i.user.id;
  if (!isSelf && cfg.ownerId && i.user.id !== cfg.ownerId) {
    return send({ title: 'Accès refusé', body: 'Tu ne peux voir que tes propres bots.' });
  }
  const subs = store.list().filter(s => s.ownerId === target.id).sort((a, b) => a.id - b.id);
  if (!subs.length) {
    return send({
      title: isSelf ? 'Mes bots' : `Bots de ${target.username}`,
      body: isSelf ? "Tu n'as aucun bot sur ce manager. Le propriétaire du manager doit t'en donner un avec `/donner`." : `Aucun bot donné à <@${target.id}>.`
    });
  }
  const lines = subs.map(s => {
    const running = runner.isRunning(s.id);
    const expired = Number(s.expiresAt) && Number(s.expiresAt) <= Date.now();
    const state = expired ? 'expiré' : running ? 'en ligne' : s.token ? 'arrêté' : 'sans token';
    return `**#${s.id} ${s.product}** : ${state}\n-# ${s.name ?? 'sans nom'}, expire <t:${Math.floor((Number(s.expiresAt) || Date.now()) / 1000)}:R>`;
  });
  const t = ui.pages(lines, page, p => `mgr_page:mesbots:${target.id}:${p}`);
  return send({
    title: isSelf ? 'Mes bots' : `Bots de ${target.username}`,
    desc: `**${subs.length}** bot(s)`,
    thumb: ui.imageOf(target),
    body: [t.text, isSelf ? 'Pour démarrer ou changer le token : `/changetoken`. Pour les infos et inviter : `/mybot`.' : null],
    rows: t.rows
  });
}
