const { SlashCommandBuilder } = require('discord.js');
const { data, save, genCode } = require('../utils/db');
const { text, sep, v2e } = require('../utils/ui');
const S = require('../utils/shop');
const runner = require('../utils/runner');

const HOURS = 24;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('essai')
    .setDescription(`Essayer un bot gratuitement pendant ${HOURS} h (une seule fois)`)
    .addStringOption(o => o.setName('bot').setDescription('Le bot à essayer').setRequired(true).setAutocomplete(true)),
  autocomplete: i => {
    const q = i.options.getFocused().toString().toLowerCase();
    return i.respond(S.products().filter(p => !S.isPack(p) && p.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p, value: p }))).catch(() => {});
  },
  execute: i => {
    const product = i.options.getString('bot');
    if (!S.products().includes(product) || S.isPack(product)) return i.reply(v2e([text('Ce bot n’est pas disponible à l’essai.')]));
    const trials = (data.trials ??= {});
    if (trials[i.user.id]) return i.reply(v2e([text('Tu as déjà utilisé ton essai gratuit. Tu peux acheter un bot avec `/buybot`.')]));
    if (data.subs.some(s => s.ownerId === i.user.id)) return i.reply(v2e([text('L’essai est réservé aux personnes qui n’ont pas encore de bot.')]));
    const s = {
      id: data.counter++, orderId: null, ownerId: i.user.id, product, trial: true,
      expiresAt: Date.now() + HOURS * 3600000, token: null, name: null, appId: null, code: genCode(),
      status: runner.metaOf(product).defaultStatus ?? { type: 'Playing', text: '', presence: 'online' },
      expired: false, createdAt: Date.now()
    };
    data.subs.push(s);
    trials[i.user.id] = { at: Date.now(), product, subId: s.id };
    save();
    return i.reply(v2e([
      text(`## 🎉 Essai de ${product}`), sep(),
      text(`Ton bot **${product}** (n°${s.id}) est à toi pendant **${HOURS} h**, jusqu’à <t:${Math.floor(s.expiresAt / 1000)}:t>.\n\nPour le démarrer : \`/changetoken\`. S’il te plaît, garde-le avec \`/renewbot\` avant la fin.`)
    ]));
  }
};
