const {
  SlashCommandBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
  SeparatorSpacingSize, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');

const text = c => new TextDisplayBuilder().setContent(c);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

function remaining(ms) {
  if (ms <= 0) return 'expiré';
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d} jour${d > 1 ? 's' : ''}`);
  if (h) parts.push(`${h} heure${h > 1 ? 's' : ''}`);
  if (m && !d) parts.push(`${m} minute${m > 1 ? 's' : ''}`);
  return parts.join(' ') || "moins d'une minute";
}

const dateFr = ms => new Date(ms).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });

function inviteUrl(client, sub) {
  const id = sub?.appId || client?.user?.id;
  if (!id) return null;
  return `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot+applications.commands&permissions=8`;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mybot')
    .setDescription("Afficher le temps restant de l'abonnement et inviter le bot"),
  async execute(i, client, sub) {
    if (sub?.ownerId && i.user.id !== sub.ownerId) {
      const denied = new ContainerBuilder().setAccentColor(0x6366F1).addTextDisplayComponents(text('Seul le propriétaire du bot peut utiliser cette commande.'));
      return i.reply({ components: [denied], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }
    const expiresAt = Number(sub?.expiresAt);
    const name = sub?.name || client?.user?.username || 'Mon bot';
    const product = sub?.product || 'Bot personnalisé';
    const lines = [`**Bot :** ${name}`, `**Produit :** ${product}`];
    if (Number.isFinite(expiresAt) && expiresAt > 0) {
      const left = remaining(expiresAt - Date.now());
      lines.push(`**Fin de l'abonnement :** <t:${Math.floor(expiresAt / 1000)}:F> (${dateFr(expiresAt)})`);
      lines.push(`**Temps restant :** ${left} (<t:${Math.floor(expiresAt / 1000)}:R>)`);
    } else {
      lines.push("**Abonnement :** aucune date de fin enregistrée.");
    }

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(text('## Mon bot'))
      .addSeparatorComponents(sep())
      .addTextDisplayComponents(text(lines.join('\n')));

    const url = inviteUrl(client, sub);
    if (url) {
      container.addSeparatorComponents(sep()).addActionRowComponents(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Inviter le bot').setEmoji('📨').setURL(url)
        )
      );
    }
    container.addSeparatorComponents(sep()).addTextDisplayComponents(text('-# © NexStudio'));

    return i.reply({ components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
};
