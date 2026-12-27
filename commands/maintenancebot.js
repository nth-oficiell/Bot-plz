const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2, v2eph } = require('../utils/ui');
const S = require('../utils/shop');
const runner = require('../utils/runner');

// Maintenance d'un seul type de bot : tous ses exemplaires s'arrêtent, leurs clients reçoivent un MP,
// puis tout redémarre quand la maintenance est finie.
module.exports = {
  data: new SlashCommandBuilder()
    .setName('maintenancebot')
    .setDescription('Mettre un seul type de bot en maintenance, avec un message aux clients (owners)')
    .addStringOption(o => o.setName('bot').setDescription('Le type de bot').setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName('action').setDescription('Début ou fin').setRequired(true)
      .addChoices({ name: 'Commencer', value: 'on' }, { name: 'Terminer', value: 'off' }))
    .addStringOption(o => o.setName('message').setDescription('Message pour les clients').setMaxLength(500)),
  autocomplete: i => {
    const q = i.options.getFocused().toString().toLowerCase();
    return i.respond(S.allProducts().filter(p => p.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p, value: p }))).catch(() => {});
  },
  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2eph([text('Seuls les owners peuvent faire ça.')]));
    await i.deferReply({ ephemeral: true });
    const product = i.options.getString('bot');
    const on = i.options.getString('action') === 'on';
    const note = (i.options.getString('message') || '').trim();
    const subs = data.subs.filter(s => s.product === product && !s.expired);
    const m = (data.productMaintenance ??= {});
    if (on) m[product] = { at: Date.now(), message: note }; else delete m[product];
    for (const s of subs) {
      s.maintenance = on || undefined;
      if (on) runner.stop(s.id);
      else if (s.token && !s.suspended && !s.disabled) runner.start(s);
    }
    save();
    const owners = [...new Set(subs.map(s => s.ownerId))];
    let told = 0;
    for (const id of owners) {
      const t = on
        ? `**${product}** est en maintenance pour un moment, ton bot est arrêté le temps des travaux.${note ? `\n> ${note}` : ''}`
        : `La maintenance de **${product}** est finie : ton bot redémarre.${note ? `\n> ${note}` : ''}`;
      try { const u = await i.client.users.fetch(id); await u.send(v2([text(on ? '## Maintenance en cours' : '## Maintenance terminée'), sep(), text(t)])); told++; } catch {}
    }
    return i.editReply(v2([text(`${product} : maintenance ${on ? 'commencée' : 'terminée'}. ${subs.length} bot(s) ${on ? 'arrêté(s)' : 'relancé(s)'}, ${told} client(s) prévenu(s).`)]));
  }
};
