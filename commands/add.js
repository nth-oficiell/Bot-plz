const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, ts, v2, v2e } = require('../utils/ui');
const S = require('../utils/shop');
const G = require('../utils/gifts');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('add')
    .setDescription('Commandes réservées aux owners')
    .addSubcommand(sc => sc
      .setName('bot')
      .setDescription('Ajouter un bot à un membre')
      .addStringOption(o => o.setName('type').setDescription('Type de bot').setRequired(true).setAutocomplete(true))
      .addStringOption(o => o.setName('temps').setDescription("Durée : 1h, 1j, 7j, 1 mois, 1 an…").setRequired(true).setAutocomplete(true).setMaxLength(20))
      .addUserOption(o => o.setName('user').setDescription('Membre qui reçoit le bot').setRequired(true))),

  autocomplete: i => {
    const f = i.options.getFocused(true);
    if (f.name === 'temps') return i.respond(G.durationChoices(f.value));
    const q = String(f.value).toLowerCase();
    return i.respond(S.allProducts().filter(p => p.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p, value: p })));
  },

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const type = i.options.getString('type');
    const rawDur = i.options.getString('temps');
    const dur = G.parseDuration(rawDur);
    if (!dur) return i.reply(v2e([text(`Durée \`${rawDur}\` illisible. Exemples : \`1h\`, \`2j\`, \`1 semaine\`, \`3 mois\`, \`1 an\` (de 10 minutes à 5 ans).`)]));
    const user = i.options.getUser('user');
    if (user.bot) return i.reply(v2e([text('Impossible d\'ajouter un bot à un compte bot.')]));
    if (!S.allProducts().includes(type)) return i.reply(v2e([text('Type de bot introuvable.')]));

    const sub = G.grantBot(user.id, type, dur, 'add', i.user.id);

    try {
      await user.send(v2([
        text('## Nouveau bot'),
        sep(),
        text(`Un bot **${type}** (n°${sub.id}) vous a été ajouté, il expire <t:${ts(sub.expiresAt)}:R>.\nUtilisez \`/mybots\` pour le gérer puis \`/changetoken\` pour le démarrer.`)
      ]));
    } catch {}

    return i.reply(v2e([
      text('## Bot ajouté'),
      sep(),
      text(`**${type}** n°${sub.id} ajouté à <@${user.id}> (\`${user.id}\`) pour **${dur.label}**.\nExpire <t:${ts(sub.expiresAt)}:R>.`)
    ]));
  }
};
