const { SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const { ready, authUrl } = require('../src/oauth');
const web = require('../src/web');
const { container, row, linkButton } = require('../src/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Autoriser le bot a te rajouter si le serveur est recree'),
  execute: async (i, client, sub) => {
    const cfg = botconfig.get();
    const appId = client?.user?.id || i.client?.user?.id || '';
    const err = ready(cfg, appId);
    if (err) {
      return i.reply(container({
        title: 'Configuration requise',
        body: `${err}\n\n**A renseigner dans \`config.js\` :**\n- \`clientSecret\` : secret OAuth2 de l'application du bot\n- \`redirectUri\` : URL de redirection declaree dans le Developer Portal (OAuth2 > Redirects)\n- \`tlsCert\` et \`tlsKey\` : chemins des certificats si le bot sert lui-meme le HTTPS\n\n**Application du bot :** \`${appId || 'inconnue'}\`\n\nUtilise \`/tuto\` pour la configuration complete.`
      }));
    }
    const up = await web.ensure(sub, client || i.client);
    if (!up) {
      const reason = web.lastError(sub) || "le serveur web n'a pas pu demarrer";
      let mode = 'HTTP (sans certificat)';
      if (cfg.tlsCert && cfg.tlsKey) mode = 'HTTPS (tlsCert / tlsKey)';
      return i.reply(container({
        title: 'Serveur de verification indisponible',
        body: `**Cause :** ${reason}\n\n**Configuration lue :**\n- \`port\` : ${cfg.port}\n- \`redirectUri\` : ${cfg.redirectUri}\n- mode : ${mode}\n\nSi \`redirectUri\` commence par \`https://\` et que le bot sert en HTTP, place un reverse proxy HTTPS devant le port \`${cfg.port}\`, ou renseigne \`tlsCert\` et \`tlsKey\` dans \`config.js\`. Sinon change \`port\` pour un port libre, puis relance \`/verify\`.`
      }));
    }
    return i.reply(container({
      title: 'Verification',
      body: "Clique sur le bouton ci-dessous et connecte-toi avec ton compte Discord.\nTu autorises uniquement ton identite et le fait de pouvoir etre rajoute a un serveur.\n\nTu peux retirer ton autorisation a tout moment avec `/forget`.",
      rows: [row(linkButton('Autoriser sur Discord', authUrl(cfg, appId)))]
    }));
  }
};
