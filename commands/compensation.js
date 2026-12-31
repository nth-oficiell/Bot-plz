const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2e } = require('../utils/ui');
const runner = require('../utils/runner');

const DAY = 24 * 3600 * 1000;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('compensation')
    .setDescription('Ajouter des jours à tous les bots (owners)')
    .addIntegerOption(o => o
      .setName('jour')
      .setDescription('Nombre de jours ajoutés à chaque bot')
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(365)),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const days = i.options.getInteger('jour', true);
    const now = Date.now();
    const revived = [];
    let count = 0, needToken = 0;
    for (const s of data.subs) {
      const old = Number(s.expiresAt) || now;
      const ended = Boolean(s.expired) || old <= now;
      // Un bot fini repart d'aujourd'hui ; sinon les jours s'ajoutent à sa date de fin.
      s.expiresAt = Math.max(old, now) + days * DAY;
      s.expired = false;
      s.reminded3 = false;
      s.reminded1 = false;
      count++;
      try { runner.writeConfig(s); } catch {}
      if (!ended) continue;
      if (s.disabled || s.suspended) continue;
      if (s.token) revived.push(s);
      else needToken++;
    }
    save();
    const plural = n => (n > 1 ? 's' : '');
    await i.reply(v2e([
      text('## Compensation'),
      sep(),
      text(
        `**${days} jour${plural(days)}** ajouté${plural(days)} à **${count}** bot${plural(count)}.` +
        (revived.length ? `\n**Bots relancés :** ${revived.length}` : '') +
        (needToken ? `\n**Bots expirés à reconnecter :** ${needToken} (leur propriétaire doit remettre le token avec \`/changetoken\`).` : '')
      ),
    ]));
    try { require('../utils/webpanel').logAudit({ id: i.user.id, name: i.user.username }, 'duration', `Compensation : ${days} jour(s) ajouté(s) à ${count} bot(s)`, { kind: 'duration' }); } catch (e) { console.error('[compensation]', e.message); }
    for (const s of revived) runner.start(s).catch(e => console.error('[compensation]', e.message));
  },
};
