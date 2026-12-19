const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const runner = require('../utils/runner');

const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = {
  data: new SlashCommandBuilder()
    .setName('restartall')
    .setDescription('Redémarrer tous les bots actifs (owners)'),
  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const subs = data.subs.filter(s => s.token && !s.expired && !s.disabled && !s.suspended);
    let ok = 0;
    const fails = [];
    for (const s of subs) {
      const r = await runner.start(s);
      if (r.ok) ok++;
      else fails.push(`n°${s.id} (${s.product}) : ${r.error}`);
      await sleep(700);
    }
    return i.editReply(v2([
      text('## Redémarrage des bots'),
      sep(),
      text(`**Bots redémarrés :** ${ok}/${subs.length}` + (fails.length ? `\n\n**Échecs :**\n${fails.slice(0, 15).map(f => `- ${f}`).join('\n')}${fails.length > 15 ? `\n- et ${fails.length - 15} autre(s)` : ''}` : ''))
    ]));
  }
};
