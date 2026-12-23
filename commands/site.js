const { SlashCommandBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { text, sep, row, v2 } = require('../utils/ui');
const webpanel = require('../utils/webpanel');

const isUrl = u => /^https?:\/\/[^\s<>]+$/i.test(u);

// Bouton lien : toujours cliquable, contrairement a un lien markdown [url](url).
function openButton(url) {
  if (!isUrl(url)) return null;
  return row(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel('Ouvrir le panneau web')
      .setEmoji('🌐')
      .setURL(url)
  );
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('site')
    .setDescription('Affiche le lien du panneau web de gestion des bots (avec le port)'),

  execute: async i => {
    await i.deferReply();
    let info;
    try {
      info = await webpanel.siteInfo();
    } catch {
      info = { enabled: false, port: null, publicUrl: null, urls: [] };
    }
    if (!info.enabled) {
      return i.editReply(v2([
        text('## Panneau web'),
        sep(),
        text("Le panneau web est désactivé (`webPanel.enabled = false`).")
      ]));
    }
    const urls = Array.isArray(info.urls) ? info.urls.filter(Boolean) : [];
    const main = urls[0] || '';
    const others = urls.slice(1);
    const valid = isUrl(main);

    const lines = [`**Lien :** ${valid ? main : `\`${main || 'inconnu'}\``}`];
    if (info.port != null) lines.push(`**Port :** \`${info.port}\``);
    if (others.length) lines.push(`**Autres adresses :** ${others.map(u => (isUrl(u) ? u : `\`${u}\``)).join(' · ')}`);

    const parts = [
      text('## 🌐 Panneau web Glow Bots'),
      sep(),
      text(lines.join('\n')),
      text('Connecte-toi avec Discord pour gérer tes bots : démarrer, arrêter, statut, token, abonnement, serveurs et erreurs.')
    ];
    if (!valid) parts.push(text("-# Adresse publique introuvable : remplace `<ip-de-l-hebergeur>` par l'IP de ton hébergeur."));
    const button = openButton(main);
    if (button) parts.push(sep(), button);
    return i.editReply({ ...v2(parts), allowedMentions: { parse: [] } });
  }
};
