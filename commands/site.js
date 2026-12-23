const { SlashCommandBuilder } = require('discord.js');
const { text, sep, v2 } = require('../utils/ui');
const webpanel = require('../utils/webpanel');

// Lien cliquable si l'adresse est une vraie URL, sinon code (ex. placeholder <ip-de-l-hebergeur>).
const link = u => (/^https?:\/\/[^\s<>]+$/i.test(u) ? `[${u}](${u})` : `\`${u}\``);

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
    const lines = [`**Lien du site :** ${link(main)}`];
    if (info.port != null) lines.push(`**Port :** \`${info.port}\``);
    if (others.length) lines.push(`**Autres adresses :** ${others.map(link).join(' · ')}`);
    if (!main || main.includes('<ip-de-l-hebergeur>')) {
      lines.push("-# Adresse publique introuvable : remplace `<ip-de-l-hebergeur>` par l'IP de ton hébergeur.");
    }
    lines.push('', 'Connecte-toi avec Discord pour gérer tes bots : démarrer, arrêter, statut, token, abonnement, serveurs et erreurs.');
    return i.editReply({
      ...v2([
        text('## 🌐 Panneau web Glow Bots'),
        sep(),
        text(lines.join('\n'))
      ]),
      allowedMentions: { parse: [] }
    });
  }
};
