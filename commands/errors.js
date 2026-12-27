const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const errorlog = require('../utils/errorlog');
const { text, sep, fit, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('errors')
    .setDescription('Afficher le journal des erreurs des bots et du manager (owners)')
    .addBooleanOption(o => o.setName('vider').setDescription('Vider le journal après affichage')),
  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const clear = !!i.options.getBoolean('vider');
    const list = errorlog.recent(12);
    const body = list.length
      ? fit(list.map(e => {
        const who = e.subId
          ? `Bot n°${e.subId} (${e.product})${e.name ? ` · ${e.name}` : ''}`
          : 'Manager';
        const source = e.source ? ` · ${e.source}` : '';
        const msg = String(e.message || '').replace(/`/g, "'").slice(0, 200);
        return `**${who}**${source} · <t:${Math.floor(e.at / 1000)}:R>\n\`${msg}\``;
      }), '\n\n')
      : 'Aucune erreur enregistrée.';
    if (clear) errorlog.clear();
    const lines = [text('## Journal des erreurs'), sep(), text(body)];
    if (clear) lines.push(text('-# Journal vidé.'));
    if (config.channels?.errors) lines.push(text(`-# Les nouvelles erreurs sont aussi envoyées dans <#${config.channels.errors}>.`));
    return i.reply(v2e(lines));
  }
};
