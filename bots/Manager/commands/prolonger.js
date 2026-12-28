const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const { addMonths, fmtDate } = require('../src/dates');
const store = require('../src/store');
const runner = require('../src/runner');
const ui = require('../src/ui');
const { autocomplete } = require('./retirer');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('prolonger')
    .setDescription('Ajouter des mois à un bot déjà donné')
    .addIntegerOption(o => o
      .setName('id')
      .setDescription('Numéro du bot (voir /bots)')
      .setRequired(true)
      .setAutocomplete(true))
    .addIntegerOption(o => o
      .setName('mois')
      .setDescription('Nombre de mois à ajouter (1 par défaut)')
      .setRequired(false)
      .setMinValue(1)
      .setMaxValue(24)),

  autocomplete,

  async execute(i) {
    const cfg = botconfig.get();
    if (cfg.ownerId && i.user.id !== cfg.ownerId) {
      return i.reply(ui.payload({ title: 'Accès refusé', body: 'Seul le propriétaire de ce manager peut prolonger des bots.', ephemeral: true }));
    }
    const sub = store.find(i.options.getInteger('id', true));
    if (!sub) return i.reply(ui.payload({ title: 'Introuvable', body: 'Aucun bot trouvé avec ce numéro.', ephemeral: true }));
    const months = i.options.getInteger('mois') || 1;
    // Un bot déjà fini repart d'aujourd'hui, sinon les mois s'ajoutent à la date de fin.
    sub.expiresAt = addMonths(Math.max(Date.now(), Number(sub.expiresAt) || 0), months);
    sub.months = (Number(sub.months) || 0) + months;
    store.save();
    await i.deferReply({ flags: MessageFlags.Ephemeral });

    // Relancé s'il était arrêté. S'il tourne, seule sa date change.
    let state = 'Le membre doit encore enregistrer son token avec `/changetoken`.';
    if (runner.isRunning(sub.id)) {
      runner.writeConfig(sub);
      state = 'Il continue de tourner, sans coupure.';
    } else if (sub.token && !sub.disabled) {
      const r = await runner.start(sub);
      state = r.ok ? 'Il est de nouveau en ligne.' : `Il n'a pas pu redémarrer : ${r.error}`;
    }
    const name = `**${sub.name ?? sub.product}** (n°${sub.id})`;
    i.client.users.fetch(sub.ownerId).then(user => user.send(ui.payload({
      title: 'Bot prolongé',
      body: `${name} est prolongé de ${months} mois.\n**Nouvelle fin :** ${fmtDate(sub.expiresAt)}`
    }))).catch(() => {});
    return i.editReply(ui.payload({
      title: 'Bot prolongé',
      body: [`**Bot :** ${name}\n**Membre :** <@${sub.ownerId}>\n**Ajouté :** ${months} mois\n**Nouvelle fin :** ${fmtDate(sub.expiresAt)}`, state],
      edit: true
    }));
  }
};
