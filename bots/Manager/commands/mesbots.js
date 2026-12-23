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
    const cfg = botconfig.get();
    const targetOpt = i.options.getUser('membre');
    let target = i.user;
    if (targetOpt && targetOpt.id !== i.user.id) {
      if (cfg.ownerId && i.user.id !== cfg.ownerId) {
        return i.reply(ui.payload({ title: 'Accès refusé', color: ui.RED, body: 'Tu ne peux voir que tes propres bots.', ephemeral: true }));
      }
      target = targetOpt;
    }
    const isSelf = target.id === i.user.id;
    const subs = store.list().filter(s => s.ownerId === target.id).sort((a, b) => a.id - b.id);
    if (!subs.length) {
      return i.reply(ui.payload({
        title: isSelf ? 'Mes bots' : `Bots de ${target.username}`,
        body: isSelf ? "Tu n'as aucun bot sur ce manager. Le propriétaire du manager doit t'en donner un avec `/donner`." : `Aucun bot donné à <@${target.id}>.`,
        ephemeral: true
      }));
    }
    const lines = subs.slice(0, 30).map(s => {
      const running = runner.isRunning(s.id);
      const expired = Number(s.expiresAt) && Number(s.expiresAt) <= Date.now();
      const state = expired ? 'expiré' : running ? 'en ligne' : s.token ? 'arrêté' : 'sans token';
      return `**#${s.id}** · ${s.product} · ${state}\n-# ${s.name ?? 'Non setup'} · expire <t:${Math.floor((Number(s.expiresAt) || Date.now()) / 1000)}:R>`;
    });
    if (subs.length > 30) lines.push(`-# … et ${subs.length - 30} autre(s)`);
    const body = [lines.join('\n'), isSelf ? 'Pour démarrer ou changer le token : `/changetoken`. Pour les infos et inviter : `/mybot`.' : null];
    return i.reply(ui.payload({
      title: isSelf ? 'Mes bots' : `Bots de ${target.username}`,
      desc: `**${subs.length}** bot(s)`,
      thumb: ui.imageOf(target),
      body,
      ephemeral: true
    }));
  }
};
