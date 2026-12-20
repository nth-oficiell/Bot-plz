const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, ts, v2, v2e } = require('../utils/ui');
const S = require('../utils/shop');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('add')
    .setDescription('Commandes réservées aux owners')
    .addSubcommand(sc => sc
      .setName('bot')
      .setDescription('Ajouter un bot à un membre')
      .addStringOption(o => o.setName('type').setDescription('Type de bot').setRequired(true).setAutocomplete(true))
      .addIntegerOption(o => o.setName('temps').setDescription("Durée de l'abonnement").setRequired(true)
        .addChoices(...config.durations.map(d => ({ name: d.label, value: d.months }))))
      .addUserOption(o => o.setName('user').setDescription('Membre qui reçoit le bot').setRequired(true))),

  autocomplete: i => {
    const q = i.options.getFocused().toLowerCase();
    return i.respond(S.allProducts().filter(p => p.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p, value: p })));
  },

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const type = i.options.getString('type');
    const months = i.options.getInteger('temps');
    const user = i.options.getUser('user');
    if (user.bot) return i.reply(v2e([text('Impossible d\'ajouter un bot à un compte bot.')]));
    if (!S.allProducts().includes(type)) return i.reply(v2e([text('Type de bot introuvable.')]));

    const [{ sub }] = S.grantOrder({ id: S.orderId(), userId: user.id, items: [{ product: type, months, qty: 1 }] });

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
      text(`**${type}** n°${sub.id} ajouté à <@${user.id}> (\`${user.id}\`) pour **${S.durLabel(months)}**.\nExpire <t:${ts(sub.expiresAt)}:R>.`)
    ]));
  }
};
