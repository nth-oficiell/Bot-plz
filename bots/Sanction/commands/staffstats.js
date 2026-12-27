const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const { card, error, fit, imageOf } = require('../utils/ui.js');

const DAY = 86400000;
const PERIODS = { 7: 'sur les 7 derniers jours', 30: 'sur les 30 derniers jours', 0: 'depuis le début' };

// Moment d'une sanction : il est dans son identifiant (« s » + date + 4 caractères), sinon on lit le jour affiché.
function when(s) {
  const m = /^s([0-9a-z]{7,9})[0-9a-z]{4}$/.exec(String(s?.id || ''));
  const t = m ? parseInt(m[1], 36) : NaN;
  if (t > 1.5e12 && t < Date.now() + DAY) return t;
  const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s?.date || ''));
  return d ? new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1])).getTime() : 0;
}

// { modérateur: { total, types: { Mute: 3 } } } sur la période (0 = tout).
function count(db, days, now = Date.now()) {
  const out = new Map();
  for (const list of Object.values(db.sanctions || {})) {
    for (const s of Array.isArray(list) ? list : []) {
      if (!s?.moderator || (days && now - when(s) > days * DAY)) continue;
      const m = out.get(s.moderator) || { total: 0, types: {} };
      m.total++;
      m.types[s.type || 'Sanction'] = (m.types[s.type || 'Sanction'] || 0) + 1;
      out.set(s.moderator, m);
    }
  }
  return out;
}
const detail = types => Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(' · ');

module.exports = {
  when, count,
  data: new SlashCommandBuilder()
    .setName('staffstats')
    .setDescription('Voir combien de sanctions chaque modérateur a données.')
    .addUserOption(opt => opt.setName('utilisateur').setDescription('Un seul modérateur').setRequired(false))
    .addIntegerOption(opt => opt.setName('jours').setDescription('Période').setRequired(false)
      .addChoices({ name: '7 jours', value: 7 }, { name: '30 jours', value: 30 }, { name: 'Depuis le début', value: 0 })),

  async execute(interaction) {
    if (getUserPerm(interaction.member) < 6) return interaction.reply(error('Permission insuffisante (Perm 6).', { ephemeral: true }));
    const target = interaction.options.getUser('utilisateur');
    const asked = interaction.options.getInteger('jours');
    const db = getDb();

    if (target) {
      const lines = Object.entries(PERIODS).sort((a, b) => (Number(a[0]) || 1e9) - (Number(b[0]) || 1e9)).map(([days, label]) => {
        const m = count(db, Number(days)).get(target.id);
        return `**${label[0].toUpperCase()}${label.slice(1)} :** ${m ? `${m.total} sanction${m.total > 1 ? 's' : ''}\n-# └ ${detail(m.types)}` : 'aucune sanction'}`;
      });
      return interaction.reply(card({ title: 'Statistiques du staff', desc: `<@${target.id}>`, thumb: imageOf(target), body: lines.join('\n') }));
    }

    const days = PERIODS[asked] ? asked : 7;
    const rows = [...count(db, days)].sort((a, b) => b[1].total - a[1].total);
    const total = rows.reduce((n, [, m]) => n + m.total, 0);
    return interaction.reply(card({
      title: 'Statistiques du staff',
      desc: `**${total}** sanction${total > 1 ? 's' : ''} ${PERIODS[days]}`,
      body: rows.length
        ? fit(rows.map(([id, m], n) => `**${n + 1}.** <@${id}> · **${m.total}**\n-# └ ${detail(m.types)}`))
        : 'Aucune sanction sur cette période.',
    }));
  }
};
