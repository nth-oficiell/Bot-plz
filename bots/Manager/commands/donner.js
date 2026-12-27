const { SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const products = require('../src/products');
const runner = require('../src/runner');
const store = require('../src/store');
const ui = require('../src/ui');

function addMonths(t, m) {
  const d = new Date(t), day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + m);
  // Le 31 janvier + 1 mois donne le 28 février, pas le 3 mars.
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

const fmtDate = ms => `<t:${Math.floor(Number(ms) / 1000)}:F>`;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('donner')
    .setDescription('Donner un bot autorisé à un membre')
    .addStringOption(o => o
      .setName('bot')
      .setDescription('Bot à donner')
      .setRequired(true)
      .setAutocomplete(true)
      .setMaxLength(100))
    .addUserOption(o => o
      .setName('membre')
      .setDescription('Membre qui reçoit le bot')
      .setRequired(true))
    .addIntegerOption(o => o
      .setName('mois')
      .setDescription('Durée en mois')
      .setRequired(false)
      .setMinValue(1)
      .setMaxValue(24)),

  autocomplete: i => {
    const q = String(i.options.getFocused() || '').toLowerCase();
    const list = products.allowed()
      .filter(p => p.toLowerCase().includes(q))
      .slice(0, 25)
      .map(p => ({ name: p, value: p }));
    return i.respond(list);
  },

  async execute(i) {
    const cfg = botconfig.get();
    const panel = i.client.panelConf?.('bot')?.mg || {};
    if (cfg.ownerId && i.user.id !== cfg.ownerId && !(panel.staff || []).includes(i.user.id)) {
      return i.reply(ui.payload({
        title: 'Accès refusé', color: ui.RED,
        body: 'Seul le propriétaire de ce manager peut donner des bots.',
        ephemeral: true
      }));
    }
    const allowed = products.allowed();
    if (!allowed.length) {
      return i.reply(ui.payload({
        title: 'Aucun bot autorisé', color: ui.RED,
        body: "Aucun bot n'est autorisé pour ce manager. Le propriétaire du manager principal doit définir les accès avec `/manager` sur son manager.",
        ephemeral: true
      }));
    }
    const rawBot = String(i.options.getString('bot', true) || '').trim();
    const product = allowed.find(p => p.toLowerCase() === rawBot.toLowerCase());
    if (!product) {
      return i.reply(ui.payload({
        title: 'Bot non autorisé', color: ui.RED,
        body: `Ce bot n'est pas autorisé pour ce manager.\n**Bots autorisés :** ${allowed.join(', ')}`,
        ephemeral: true
      }));
    }
    const member = i.options.getUser('membre', true);
    if (member.bot) {
      return i.reply(ui.payload({ title: 'Impossible', color: ui.RED, body: "Un bot ne peut pas recevoir d'abonnement.", ephemeral: true }));
    }
    const months = Math.min(i.options.getInteger('mois') || panel.months || 1, panel.maxMonths || 24);
    const meta = runner.metaOf(product);
    const expiresAt = addMonths(Date.now(), months);
    const added = store.add({
      ownerId: member.id,
      product,
      months,
      expiresAt,
      token: null,
      name: null,
      appId: null,
      disabled: false,
      status: meta.defaultStatus ?? { type: 'Playing', text: '', presence: 'online' },
      code: store.genCode()
    });

    // Sans attendre le message privé : trop long, Discord annulait la réponse à la commande.
    member.send(ui.payload({
      title: 'Nouveau bot', color: ui.GREEN,
      body: [`Le bot **${product}** (n°${added.id}) t'a été donné sur ce manager.\n**Expiration :** ${fmtDate(expiresAt)}`, 'Utilise `/mesbots` pour le voir, puis `/changetoken` pour enregistrer le token de ton bot et le démarrer.']
    })).catch(() => {});

    return i.reply(ui.payload({
      title: 'Bot donné', color: ui.GREEN,
      thumb: ui.imageOf(member),
      body: [`**Bot :** ${product} (n°${added.id})\n**Membre :** <@${member.id}> (\`${member.id}\`)\n**Durée :** ${months} mois\n**Expire :** ${fmtDate(expiresAt)}`, 'Le membre doit lancer `/changetoken` avec le token de son bot pour le démarrer.'],
      ephemeral: true
    }));
  }
};
