const { SlashCommandBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const { text, sep, row, ts, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('delbot')
    .setDescription('Supprimer un bot (owners)')
    .addIntegerOption(o => o.setName('id').setDescription('Numéro du bot').setRequired(true).setAutocomplete(true)),

  autocomplete: i => {
    const q = i.options.getFocused().toString().toLowerCase();
    const list = data.subs
      .filter(s => `${s.id} ${s.name ?? ''} ${s.product} ${s.ownerId}`.toLowerCase().includes(q))
      .slice(0, 25)
      .map(s => ({ name: `${s.id}) ${s.name ?? 'Non setup'} - ${s.product} (${s.ownerId})`.slice(0, 100), value: s.id }));
    return i.respond(list);
  },

  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const s = data.subs.find(x => x.id === i.options.getInteger('id'));
    if (!s) return i.reply(v2e([text('Bot introuvable.')]));
    return i.reply(v2e([
      text('## Supprimer le bot'),
      sep(),
      text(`**${s.name ?? 'Non setup'}** n°${s.id} (${s.product})\nPropriétaire : <@${s.ownerId}> (\`${s.ownerId}\`)\nExpire <t:${ts(s.expiresAt)}:R>\n\nLe bot sera arrêté et son abonnement ainsi que son dossier seront supprimés définitivement.`),
      row(
        new ButtonBuilder().setCustomId(`delbot_confirm:${s.id}`).setLabel('Supprimer').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('delbot_cancel').setLabel('Annuler').setStyle(ButtonStyle.Secondary)
      )
    ]));
  }
};
