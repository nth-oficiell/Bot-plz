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
    const cfg = botconfig.get();
    if (cfg.ownerId && i.user.id !== cfg.ownerId) {
      return i.reply(ui.payload({
        title: 'Accès refusé', color: ui.RED,
        body: 'Seul le propriétaire de ce manager peut voir tous les bots donnés.',
        ephemeral: true
      }));
    }
    const member = i.options.getUser('membre');
    const subs = store.list()
      .filter(s => !member || s.ownerId === member.id)
      .sort((a, b) => b.id - a.id);
    if (!subs.length) {
      return i.reply(ui.payload({
        title: 'Bots donnés',
        body: member ? `Aucun bot donné à <@${member.id}>.` : "Aucun bot donné pour le moment. Utilise `/donner` pour en donner un.",
        ephemeral: true
      }));
    }
    const lines = subs.slice(0, 25).map(s => {
      const running = runner.isRunning(s.id);
      const expired = Number(s.expiresAt) && Number(s.expiresAt) <= Date.now();
      const state = expired ? 'expiré' : running ? 'en ligne' : s.token ? 'arrêté' : 'sans token';
      return `**#${s.id}** · ${s.product} · <@${s.ownerId}>\n-# ${s.name ?? 'Non setup'} · ${state} · expire <t:${Math.floor((Number(s.expiresAt) || Date.now()) / 1000)}:R>`;
    });
    if (subs.length > 25) lines.push(`-# … et ${subs.length - 25} autre(s)`);
    return i.reply(ui.payload({
      title: `Bots donnés (${subs.length})`,
      body: lines.join('\n'),
      ephemeral: true
    }));
  }
};
