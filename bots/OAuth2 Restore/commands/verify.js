const { SlashCommandBuilder } = require('discord.js');
const botconfig = require('../src/botconfig');
const { ready } = require('../src/oauth');
const web = require('../src/web');
const { container, row, linkButton, imageOf, RED } = require('../src/ui');

// Panneau de vérification, utilisé par /verify et par le bouton du site.
async function build(client, sub, guildId) {
  const text = client?.panelConf?.(guildId)?.oa || {};
  const cfg = botconfig.get();
  const appId = client?.user?.id || '';
  const err = ready(cfg, appId);
  if (err) {
    return { ok: false, payload: container({
      title: 'Configuration requise',
      color: RED,
      body: `${err}\n\n**À renseigner dans \`config.js\` :**\n- \`clientSecret\` : secret OAuth2 de l'application du bot\n- \`publicUrl\` (optionnel) : URL HTTP publique du bot, ex. \`http://1.2.3.4:20280/callback\` (vide = adresse IP publique détectée automatiquement)\n\n**Sans HTTPS sur ton hébergeur :** laisse \`redirectUri\` et \`relayUrl\` vides. Le bot utilise le relais HTTPS par défaut \`https://nth-oficiell.github.io/glow-oauth/oauth.html\` : ajoute cette URL dans Developer Portal > OAuth2 > Redirects.\n\n**Application du bot :** \`${appId || 'inconnue'}\`\n\nUtilise \`/tuto\` pour la configuration complète.`
    }) };
  }
  const server = await web.ensure(sub, client);
  if (!server.ok) {
    const mode = cfg.tlsCert && cfg.tlsKey ? 'HTTPS (tlsCert / tlsKey)' : 'HTTP (sans certificat)';
    const portInfo = cfg.platformPort ? `${cfg.port} (port fourni par l'hébergeur : ${cfg.platformPort})` : `${cfg.port}`;
    return { ok: false, payload: container({
      title: 'Serveur de vérification indisponible',
      color: RED,
      body: `**Cause :** ${server.error}\n\n**Configuration lue :**\n- \`port\` : ${portInfo}\n- \`redirectUri\` : ${cfg.redirectUri || 'vide (relais par défaut)'}\n- \`publicUrl\` : ${cfg.publicUrl || 'vide (IP publique détectée)'}\n- mode : ${mode}\n\nVérifie que le port est libre (aucun autre programme ni ancien manager ne l'utilise : les bots OAuth2 Restore de ce manager partagent automatiquement le même port). Si un processus est indiqué dans la cause, arrête-le ou redémarre l'hébergeur. Vérifie aussi que \`publicUrl\`, s'il est renseigné, pointe vers le port du bot. Puis relance \`/verify\`. Utilise \`/tuto\` pour la configuration complète.`
    }) };
  }
  const link = await web.issueAuthUrl(cfg, appId, server.port);
  if (link.error) {
    return { ok: false, payload: container({
      title: 'Adresse publique introuvable',
      color: RED,
      body: `${link.error}\n\nLe relais HTTPS a besoin de l'adresse HTTP du bot pour renvoyer le membre vers lui. Renseigne \`publicUrl\` dans \`config.js\` (ex. \`http://1.2.3.4:${server.port}/callback\`), puis relance \`/verify\`.`
    }) };
  }
  return { ok: true, payload: container({
    title: text.title || 'Vérification',
    desc: text.desc || 'Autorise le bot à te rajouter si le serveur est recréé.',
    thumb: imageOf(client?.user),
    body: [
      "> **1.** Clique sur le bouton ci-dessous\n> **2.** Connecte-toi avec ton compte Discord\n> **3.** Accepte : tu autorises uniquement ton identité et le fait d'être rajouté à un serveur",
      "-# Ce lien est le même pour tout le monde : tu peux le partager. Tu peux retirer ton autorisation à tout moment avec `/forget`."
    ],
    rows: [row(linkButton(text.button || 'Autoriser sur Discord', link.url))]
  }) };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Autoriser le bot à te rajouter si le serveur est recréé'),
  execute: async (i, client, sub) => {
    // Ouvrir le port et chercher l'adresse IP peut dépasser les 3 secondes autorisées pour répondre.
    await i.deferReply();
    return i.editReply((await build(client || i.client, sub, i.guildId)).payload);
  },
  build
};
