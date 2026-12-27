const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const runner = require('../utils/runner');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unsuspend')
    .setDescription('Réactiver un bot client suspendu (owners)')
    .addIntegerOption(o => o.setName('id').setDescription('Numéro du bot').setRequired(true).setAutocomplete(true)),

  autocomplete: i => {
    const q = i.options.getFocused().toString().toLowerCase();
    const list = data.subs
      .filter(s => `${s.id} ${s.name ?? ''} ${s.product} ${s.ownerId}`.toLowerCase().includes(q))
      .slice(0, 25)
      .map(s => ({
        name: `${s.id}) ${s.name ?? 'Non setup'} - ${s.product}${s.suspended ? ' [suspendu]' : ''}`.slice(0, 100),
        value: s.id
      }));
    return i.respond(list);
  },

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const s = data.subs.find(x => x.id === i.options.getInteger('id'));
    if (!s) return i.reply(v2e([text('Bot introuvable.')]));
    if (!s.suspended) return i.reply(v2e([text("Ce bot n'est pas suspendu.")]));
    await i.deferReply(); // le démarrage prend souvent plus de 3 secondes
    delete s.suspended;
    delete s.suspendedReason;
    delete s.suspendedAt;
    s.disabled = false;
    save();
    runner.writeConfig(s);
    let note = 'Le bot est réactivé.';
    if (s.token && !s.expired) {
      const r = await runner.start(s);
      note = r.ok ? `Le bot **${r.name ?? s.name ?? 'bot'}** est redémarré.` : `Le bot est réactivé mais le démarrage a échoué : ${r.error}`;
    } else if (!s.token) {
      note = 'Le bot est réactivé. Le client doit enregistrer un token avec `/changetoken`.';
    }
    return i.editReply(v2([
      text('## Bot réactivé'),
      sep(),
      text(`**${s.name ?? 'Non setup'}** n°${s.id} (${s.product})\n${note}`)
    ]));
  }
};
