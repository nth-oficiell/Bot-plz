const { SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const { ready } = require('../src/oauth');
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
        body: `${err}\n\n**A renseigner dans \`config.js\` :**\n- \`clientSecret\` : secret OAuth2 de l'application du bot\n- \`publicUrl\` (optionnel) : URL HTTP publique du bot, ex. \`http://1.2.3.4:20280/callback\` (vide = adresse IP publique detectee automatiquement)\n\n**Sans HTTPS sur ton hebergeur :** laisse \`redirectUri\` et \`relayUrl\` vides. Le bot utilise le relais HTTPS par defaut \`https://nth-oficiell.github.io/glow-oauth/oauth.html\` : ajoute cette URL dans Developer Portal > OAuth2 > Redirects.\n\n**Application du bot :** \`${appId || 'inconnue'}\`\n\nUtilise \`/tuto\` pour la configuration complete.`
      }));
    }
    const server = await web.ensure(sub, client || i.client);
    if (!server.ok) {
      const mode = cfg.tlsCert && cfg.tlsKey ? 'HTTPS (tlsCert / tlsKey)' : 'HTTP (sans certificat)';
      const portInfo = cfg.platformPort ? `${cfg.port} (port fourni par l'hebergeur : ${cfg.platformPort})` : `${cfg.port}`;
      return i.reply(container({
        title: 'Serveur de verification indisponible',
        body: `**Cause :** ${server.error}\n\n**Configuration lue :**\n- \`port\` : ${portInfo}\n- \`redirectUri\` : ${cfg.redirectUri || 'vide (relais par defaut)'}\n- \`publicUrl\` : ${cfg.publicUrl || 'vide (IP publique detectee)'}\n- mode : ${mode}\n\nVerifie que le port est libre (aucun autre programme ni ancien manager ne l'utilise : les bots OAuth2 Restore de ce manager partagent automatiquement le meme port). Si un processus est indique dans la cause, arrete-le ou redemarre l'hebergeur. Verifie aussi que \`publicUrl\`, s'il est renseigne, pointe vers le port du bot. Puis relance \`/verify\`. Utilise \`/tuto\` pour la configuration complete.`
      }));
    }
    const link = await web.issueAuthUrl(cfg, appId, server.port);
    if (link.error) {
      return i.reply(container({
        title: 'Adresse publique introuvable',
        body: `${link.error}\n\nLe relais HTTPS a besoin de l'adresse HTTP du bot pour renvoyer le membre vers lui. Renseigne \`publicUrl\` dans \`config.js\` (ex. \`http://1.2.3.4:${server.port}/callback\`), puis relance \`/verify\`.`
      }));
    }
    return i.reply(container({
      title: 'Verification',
      body: "Ce lien est unique et le meme pour tout le monde : tu peux le partager, chaque membre peut l'utiliser sans relancer /verify.\nClique sur le bouton ci-dessous et connecte-toi avec ton compte Discord.\nTu autorises uniquement ton identite et le fait de pouvoir etre rajoute a un serveur.\n\nTu peux retirer ton autorisation a tout moment avec `/forget`.",
      rows: [row(linkButton('Autoriser sur Discord', link.url))]
    }));
  }
};
