const {
  SlashCommandBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');

let cfg = {};
try { cfg = require('../config.js') || {}; } catch {}

function remaining(expiresAt) {
  const ts = Number(expiresAt);
  if (!Number.isFinite(ts) || ts <= 0) return 'inconnu';
  const sec = Math.floor(ts / 1000);
  const ms = ts - Date.now();
  if (ms <= 0) return `expiré (<t:${sec}:R>)`;
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const parts = [];
  if (d) parts.push(`${d} jour${d > 1 ? 's' : ''}`);
  if (h) parts.push(`${h} heure${h > 1 ? 's' : ''}`);
  if (m && !d) parts.push(`${m} minute${m > 1 ? 's' : ''}`);
  const left = parts.join(' ') || "moins d'une minute";
  return `${left} — <t:${sec}:R> (<t:${sec}:f>)`;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mybot')
    .setDescription('Afficher les informations de ton bot et son abonnement'),
  async execute(i, client, sub) {
    const c = client || i.client;
    const product = sub?.product || cfg.product || 'Bot';
    const id = sub?.id ?? cfg.subId;
    const expiresAt = sub?.expiresAt ?? cfg.expiresAt;
    const appId = c?.user?.id || sub?.appId || cfg.appId;
    const lines = [
      '## Mon bot',
      `**Produit :** ${product}`,
      `**Numéro :** ${id != null && id !== '' ? `n°${id}` : 'inconnu'}`,
      `**Abonnement :** ${remaining(expiresAt)}`
    ];
    const container = new ContainerBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
    if (appId) {
      const url = `https://discord.com/oauth2/authorize?client_id=${appId}&permissions=8&scope=bot%20applications.commands`;
      container
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(new ActionRowBuilder().addComponents(
          new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Inviter').setURL(url)
        ));
    }
    return i.reply({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
  }
};
