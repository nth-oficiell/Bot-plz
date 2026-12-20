const { SlashCommandBuilder } = require('discord.js');
const { container } = require('../src/ui');

const PARTS = {
  config: {
    title: 'Tuto - Configuration',
    body: [
      '**1. Application Discord**',
      "Ouvre le Developer Portal (discord.com/developers/applications) et choisis l'application du bot, celle qui possede le token du bot.",
      "- Menu OAuth2 > Redirects : ajoute l'URL de redirection exacte, par exemple `https://mondomaine.fr/callback`.",
      '- Menu OAuth2 : copie le Client Secret.',
      '',
      '**2. Fichier config.js**',
      'Le manager genere `Buyer/<numero>/config.js`. Modifie ces valeurs :',
      '- `clientSecret` : le Client Secret de l\'application du bot.',
      '- `redirectUri` : la meme URL que dans Redirects, en HTTPS (sauf `http://localhost`).',
      '- `port` : port du serveur web du bot (`20280` par defaut). Chaque bot OAuth2 Restore doit avoir son propre port.',
      '- `tlsCert` et `tlsKey` (optionnel) : chemins du certificat et de la cle pour que le bot serve le HTTPS lui-meme. Sinon, place un reverse proxy HTTPS devant le port du bot.',
      '- `verifyRoleId` (optionnel) : ID du role a donner automatiquement aux membres verifies (`/verify`) et rajoutes par `/restore`. Laisse vide pour desactiver. Le bot doit avoir la permission **Gerer les roles** et son role doit etre au-dessus du role a donner.',
      '- Laisse `clientId` vide : le bot utilise automatiquement son propre ID.',
      '',
      '**3. Redemarrage**',
      'Redemarre le bot apres modification. La configuration est relue automatiquement toutes les 5 secondes.',
      '',
      '**Exemple de config.js**',
      '```js\nclientSecret: "SECRET_DE_TON_APPLICATION",\nredirectUri: "https://mondomaine.fr/callback",\nport: 20280\n```'
    ].join('\n')
  },
  utilisation: {
    title: 'Tuto - Utilisation',
    body: [
      '**Pour les membres**',
      '1. Un membre lance `/verify` sur un serveur ou en message prive avec le bot.',
      '2. Il clique sur « Autoriser sur Discord » et accepte.',
      '3. La page « Merci ! » confirme que son compte est sauvegarde. Si `verifyRoleId` est renseigne, le role de verification est attribue automatiquement.',
      '4. `/forget` supprime ses donnees quand il veut.',
      '',
      '**Pour les administrateurs**',
      '1. Invite le bot sur le serveur recree avec la permission **Creer une invitation** (ou Administrateur).',
      '2. Lance `/restore` : le bot rajoute tous les membres sauvegardes. `/restore membre:@Utilisateur` en ajoute un seul.',
      '3. Le resultat affiche les ajoutes, les deja presents, les echecs et leurs raisons. Si `verifyRoleId` est renseigne, le role de verification est aussi attribue aux membres ajoutes (le bot a besoin de la permission Gerer les roles).',
      '4. `/count` affiche le nombre de membres sauvegardes et de jetons expires (ils sont rafraichis automatiquement par `/restore`).',
      '5. `/support` ouvre le serveur support.',
      '',
      '**Bon a savoir**',
      "- Un membre ne peut etre ajoute que s'il a fait `/verify` jusqu'au bout.",
      "- Le bot et OAuth2 doivent etre la meme application Discord.",
      "- Si un membre a retire son autorisation, il doit relancer `/verify`."
    ].join('\n')
  },
  depannage: {
    title: 'Tuto - Depannage',
    body: [
      "**`/verify` affiche « Configuration requise »**",
      'Renseigne `clientSecret` et `redirectUri` dans config.js, puis relance la commande.',
      '',
      "**`/verify` affiche « Serveur de verification indisponible »**",
      'Le port est deja utilise ou les certificats sont illisibles. Change `port` dans config.js (un port par bot) ou verifie `tlsCert` et `tlsKey`.',
      '',
      "**Discord affiche « Invalid OAuth2 redirect_uri »**",
      '`redirectUri` doit etre identique caractere pour caractere a l\'URL dans Developer Portal > OAuth2 > Redirects, en HTTPS (sauf localhost).',
      '',
      "**`/restore` affiche « jeton OAuth2 invalide ou application differente »**",
      "Le jeton vient d'une autre application que le bot. Laisse `clientId` vide, verifie que `clientSecret` est celui de l'application du bot, redemarre puis refais `/verify`.",
      '',
      "**`/restore` affiche « permission Creer une invitation manquante »**",
      'Reinvite le bot avec la permission Creer une invitation ou Administrateur.',
      '',
      "**Un membre n'est pas ajoute**",
      "Il n'a pas termine `/verify` ou il a supprime son autorisation : il doit relancer `/verify`. Le bot doit etre membre du serveur."
    ].join('\n')
  }
};

function build(parts) {
  const list = parts.length === 1 ? [parts[0]] : ['config', 'utilisation', 'depannage'];
  const body = list.map(k => `### ${PARTS[k].title}\n${PARTS[k].body}`).join('\n\n');
  return container({ title: 'Tuto OAuth2 Restore', body });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tuto')
    .setDescription('Expliquer la configuration et l\'utilisation du bot')
    .addStringOption(o => o
      .setName('partie')
      .setDescription('Partie a afficher (toutes par defaut)')
      .setRequired(false)
      .addChoices(
        { name: 'Configuration', value: 'config' },
        { name: 'Utilisation', value: 'utilisation' },
        { name: 'Depannage', value: 'depannage' }
      )),
  execute: async i => {
    const part = i.options.getString('partie');
    return i.reply(build(part && PARTS[part] ? [part] : ['config', 'utilisation', 'depannage']));
  }
};
