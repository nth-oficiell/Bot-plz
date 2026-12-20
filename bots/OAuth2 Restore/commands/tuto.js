const { SlashCommandBuilder } = require('discord.js');
const { container } = require('../src/ui');
const { DEFAULT_RELAY_URL } = require('../src/oauth');

const PARTS = {
  config: {
    title: 'Tuto - Configuration',
    body: [
      '**1. Application Discord**',
      "Ouvre le Developer Portal (discord.com/developers/applications) et choisis l'application du bot, celle qui possede le token du bot.",
      "- Menu OAuth2 > Redirects : ajoute l'URL de redirection du relais : `" + DEFAULT_RELAY_URL + "`.",
      '- Menu OAuth2 : copie le Client Secret.',
      '',
      '**2. Fichier config.js (sans HTTPS, recommande)**',
      'Le manager genere `Buyer/<numero>/config.js`. Modifie ces valeurs :',
      "- `clientSecret` : le Client Secret de l'application du bot.",
      '- `redirectUri` : laisse vide (le relais HTTPS par defaut est utilise). Ne mets pas l\'URL du relais ici : elle va seulement dans Developer Portal > OAuth2 > Redirects.',
      '- `relayUrl` : laisse vide (relais par defaut `' + DEFAULT_RELAY_URL + '`).',
      '- `publicUrl` (optionnel) : URL HTTP publique du bot, par exemple `http://1.2.3.4:20280/callback`. Si vide, le bot detecte son adresse IP publique et utilise `http://IP:<port>/callback`. Si `publicUrl` est une URL `http://` avec un port (ex. `http://1.2.3.4:25565/callback`), le bot ecoute sur ce port.',
      '- `port` : port du serveur web du bot (`20280` par defaut). Plusieurs bots OAuth2 Restore du meme manager partagent automatiquement le meme port : un seul serveur ecoute et chaque bot a son propre chemin de callback (par ex. `/callback/<numero>`). Un autre programme ou un ancien manager ne doit pas utiliser ce port. Le port doit etre ouvert et joignable depuis le navigateur des membres. Si l\'hebergeur fournit un port (variable `SERVER_PORT`, panneaux Pterodactyl/KataBump), le bot ecoute automatiquement dessus : c\'est le seul port joignable depuis Internet. N\'utilise pas le port 80 sur un hebergeur partage (KataBump, etc.) : il appartient a l\'hebergeur. Si le port est deja utilise et que ni `publicUrl` ni `SERVER_PORT` ne sont fournis, le bot essaie automatiquement les ports suivants (`20281`, `20282`...).',
      '- `verifyRoleId` (optionnel) : ID du role a donner automatiquement aux membres verifies (`/verify`) et rajoutes par `/restore`. Laisse vide pour desactiver. Le bot doit avoir la permission **Gerer les roles** et son role doit etre au-dessus du role a donner.',
      '- Laisse `clientId` vide : le bot utilise automatiquement son propre ID.',
      '',
      '**Comment ca marche sans HTTPS :**',
      '1. Discord redirige le membre vers le relais HTTPS `' + DEFAULT_RELAY_URL + '` (page statique du depot, active avec GitHub Pages).',
      "2. Le relais renvoie le code vers le callback HTTP du bot (`publicUrl` ou `http://IP:20280/callback`).",
      "3. Le bot echange le code avec Discord en utilisant l'URL du relais. Aucun certificat, tunnel ni reverse proxy n'est necessaire sur l'hebergeur du bot.",
      '',
      '**3. Redemarrage**',
      'Redemarre le bot apres modification. La configuration est relue automatiquement toutes les 5 secondes.',
      '',
      '**Exemple de config.js**',
      '```js\nclientSecret: "SECRET_DE_TON_APPLICATION",\nredirectUri: "",\nrelayUrl: "",\npublicUrl: "",\nport: 20280\n```',
      '',
      '**Option : HTTPS direct (sans relais)**',
      "Renseigne `redirectUri` (ex. `https://mondomaine.fr/callback`) et ajoute la meme URL dans Redirects. Le bot servi par un reverse proxy HTTPS ou avec `tlsCert` et `tlsKey` recoit alors le callback directement. Renseigner `redirectUri` desactive le relais par defaut."
    ].join('\n')
  },
  utilisation: {
    title: 'Tuto - Utilisation',
    body: [
      '**Pour les membres**',
      '1. Un membre lance `/verify` sur un serveur ou en message prive avec le bot, ou utilise le lien deja partage. Le lien est unique et le meme pour tout le monde : le bot peut le partager une seule fois, chaque membre peut l\'utiliser sans relancer `/verify`.',
      '2. Il clique sur « Autoriser sur Discord » et accepte.',
      '3. La page « Merci ! » confirme que son compte est sauvegarde. Si `verifyRoleId` est renseigne, le role de verification est attribue automatiquement.',
      '4. `/forget` supprime ses donnees quand il veut.',
      '',
      '**Pour les administrateurs**',
      '1. Invite le bot sur le serveur recree avec la permission **Creer une invitation** (ou Administrateur).',
      '2. Lance `/restore` : le bot rajoute tous les membres sauvegardes. `/restore membre:@Utilisateur` en ajoute un seul.',
      '3. Le resultat affiche les ajoutes, les deja presents, les echecs et leurs raisons. Si `verifyRoleId` est renseigne, le role de verification est aussi attribue aux membres ajoutes (le bot a besoin de la permission Gerer les roles).',
      '4. `/count` affiche le nombre de membres sauvegardes et de jetons expires (ils sont rafraichis automatiquement par `/restore`).',
      '5. `/support` ouvre le serveur support. `/mybot` affiche les informations du bot et de l\'abonnement.',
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
      'Renseigne `clientSecret` dans config.js, puis relance la commande.',
      '',
      "**`/verify` affiche « Adresse publique introuvable »**",
      'Le bot n\'a pas pu detecter son IP publique. Renseigne `publicUrl` dans config.js (ex. `http://1.2.3.4:20280/callback`), verifie que le port est ouvert et joignable depuis Internet, puis relance `/verify`.',
      '',
      "**`/verify` affiche « Serveur de verification indisponible »**",
      "Le message indique la cause (port deja utilise, port refuse, certificats illisibles). Les bots OAuth2 Restore du meme manager partagent automatiquement le meme port. Si le port reste refuse, le message indique le processus qui l'utilise (PID et commande sur Linux) : arrete-le ou redemarre l'hebergeur. Si `publicUrl` est renseigne avec un port, ou si l'hebergeur fournit `SERVER_PORT`, le bot doit utiliser ce port. Sinon, le bot essaie automatiquement les ports suivants (`20281`, `20282`...). Ouvre le port utilise sur l'hebergeur. Verifie aussi `tlsCert` et `tlsKey` si tu les utilises.",
      '',
      "**Le lien renvoie vers `http://IP/callback` et le navigateur affiche « site inconnu » ou « inaccessible »**",
      "Le port 80 est souvent deja utilise par l'hebergeur (KataBump, etc.) : le bot ne peut pas le recevoir. Retire `port: 80` de config.js. Si l'hebergeur fournit un port public (variable `SERVER_PORT`), le bot l'utilise automatiquement. Sinon, mets dans `publicUrl` le port ouvert par l'hebergeur, par exemple `http://51.75.118.151:12345/callback` : le bot ecoutera sur ce port.",
      '',
      "**Discord affiche « Invalid OAuth2 redirect_uri »**",
      "En mode relais, ajoute exactement `" + DEFAULT_RELAY_URL + "` dans Developer Portal > OAuth2 > Redirects. En mode direct, `redirectUri` doit etre identique caractere pour caractere a l'URL dans Redirects.",
      '',
      "**La page du relais affiche « Lien invalide »**",
      'Le lien ne correspond plus au bot (state absent, `clientSecret` change ou `redirectUri` renseigne). Dans config.js, laisse `redirectUri` et `relayUrl` vides : l\'URL du relais (`' + DEFAULT_RELAY_URL + '`) va seulement dans Developer Portal > OAuth2 > Redirects. Apres avoir corrige config.js, relance `/verify` : le lien obtenu est ensuite le meme pour tout le monde. Si `redirectUri` contient l\'URL du relais, la nouvelle version du bot l\'utilise comme relais.',
      '',
      "**Le navigateur n'arrive pas a joindre le bot apres le relais**",
      "Le callback HTTP du bot doit etre accessible depuis Internet : ouvre le port `port` sur l'hebergeur et renseigne `publicUrl` si besoin. Si le serveur est derriere une box, fais une redirection de port ou utilise un tunnel et mets son URL dans `publicUrl`.",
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
