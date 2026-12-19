const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const runner = require('../utils/runner');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('suspend')
    .setDescription('Suspendre un bot client sans le supprimer (owners)')
    .addIntegerOption(o => o.setName('id').setDescription('Numéro du bot').setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison de la suspension').setMaxLength(300)),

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
    if (s.suspended) return i.reply(v2e([text(`Ce bot est déjà suspendu.${s.suspendedReason ? `\nRaison : ${s.suspendedReason}` : ''}`)]));
    s.suspended = true;
    s.suspendedReason = (i.options.getString('raison') || '').trim() || "Suspension par l'équipe.";
    s.suspendedAt = Date.now();
    s.disabled = true;
    save();
    runner.stop(s.id);
    runner.writeConfig(s);
    await i.reply(v2e([
      text('## Bot suspendu'),
      sep(),
      text(`**${s.name ?? 'Non setup'}** n°${s.id} (${s.product}) est suspendu.\nPropriétaire : <@${s.ownerId}> (\`${s.ownerId}\`)\n**Raison :** ${s.suspendedReason}`)
    ]));
    i.client.users.fetch(s.ownerId).then(u => u.send(v2([
      text('## Bot suspendu'),
      sep(),
      text(`Votre bot n°${s.id} (**${s.product}**) a été suspendu par l'équipe.\n**Raison :** ${s.suspendedReason}\n\nContactez le support pour plus d'informations.`)
    ]))).catch(() => {});
  }
};
