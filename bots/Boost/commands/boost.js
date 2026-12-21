const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const tokens = require('../src/tokens');
const boost = require('../src/boost');
const ui = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('boost')
    .setDescription('Faire rejoindre les membres et booster un serveur')
    .addStringOption(o => o
      .setName('serveur')
      .setDescription("Lien d'invitation (discord.gg/...) ou ID du serveur")
      .setRequired(true)
      .setMaxLength(200))
    .addIntegerOption(o => o
      .setName('nombre')
      .setDescription('Nombre de boosts à appliquer')
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(100)),

  async execute(i, client, sub) {
    if (sub?.ownerId && i.user.id !== sub.ownerId) {
      return i.reply(ui.payload({
        title: 'Accès refusé',
        body: 'Seul le propriétaire du bot peut utiliser cette commande.',
        ephemeral: true
      }));
    }
    const list = tokens.read();
    if (!list.length) {
      return i.reply(ui.payload({
        title: 'Aucun token',
        body: "Aucun token enregistré. Ajoute-les d'abord avec `/tokenadd`.",
        ephemeral: true
      }));
    }

    const input = i.options.getString('serveur', true);
    const amount = i.options.getInteger('nombre', true);
    await i.deferReply({ flags: MessageFlags.Ephemeral });

    let lastEdit = 0;
    let queue = Promise.resolve();
    const progress = (msg) => {
      const now = Date.now();
      if (now - lastEdit < 2500) return;
      lastEdit = now;
      queue = queue.then(() => i.editReply(ui.payload({ title: 'Boost en cours', body: msg, edit: true }))).catch(() => {});
    };

    try {
      await i.editReply(ui.payload({
        title: 'Boost en cours',
        body: `**Serveur :** ${input}\n**Boosts demandés :** ${amount}\n**Tokens disponibles :** ${list.length}\n\nConnexion des membres et application des boosts...`,
        edit: true
      })).catch(() => {});

      const res = await boost.boostGuild({ client, input, amount, tokens: list, onProgress: progress });
      await queue;

      const lines = [
        `**Serveur :** ${res.guildName} (\`${res.guildId}\`)`,
        `**Boosts demandés :** ${res.requested}`,
        `**Boosts appliqués :** ${res.applied}`,
        `**Membres ayant rejoint :** ${res.joined}`,
        `**Tokens utilisés :** ${res.tokensUsed}`
      ];
      if (res.remaining > 0) lines.push(`**Boosts restants :** ${res.remaining}`);
      if (res.errors.length) {
        lines.push('', `**Échecs (${res.errors.length}) :**`);
        for (const err of res.errors.slice(0, 10)) lines.push(`- ${err.who} : ${err.reason}`);
        if (res.errors.length > 10) lines.push(`- ... et ${res.errors.length - 10} autre(s)`);
      }
      const title = res.applied >= res.requested
        ? 'Boost terminé'
        : res.applied > 0 ? 'Boost partiellement terminé' : 'Aucun boost appliqué';
      return await i.editReply(ui.payload({ title, body: lines.join('\n'), edit: true }));
    } catch (e) {
      await queue;
      return i.editReply(ui.payload({ title: 'Erreur', body: e.message || 'Boost impossible.', edit: true })).catch(() => {});
    }
  }
};
