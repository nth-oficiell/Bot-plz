const { SlashCommandBuilder } = require('discord.js');
const { container } = require('../src/ui');
const { DEFAULT_RELAY_URL } = require('../src/oauth');

const PARTS = {
  config: {
    title: 'Tuto - Configuration',
    body: [
      '**1. Application Discord**',
      "Ouvre le Developer Portal (discord.com/developers/applications) et choisis l'application du bot, celle qui possède le token du bot.",
      "- Menu OAuth2 > Redirects : ajoute l'URL de redirection du relais : `" + DEFAULT_RELAY_URL + "`.",
      '- Menu OAuth2 : copie le Client Secret.',
      '',
      '**2. Fichier config.js (sans HTTPS, recommandé)**',
      'Le manager génère `Buyer/<numero>/config.js`. Modifie ces valeurs :',
      "- `clientSecret` : le Client Secret de l'application du bot.",
      '- `redirectUri` : laisse vide (le relais HTTPS par défaut est utilisé). Ne mets pas l\'URL du relais ici : elle va seulement dans Developer Portal > OAuth2 > Redirects.',
      '- `relayUrl` : laisse vide (relais par défaut `' + DEFAULT_RELAY_URL + '`).',
      '- `publicUrl` (optionnel) : URL HTTP publique du bot, par exemple `http://1.2.3.4:20280/callback`. Si vide, le bot détecte son adresse IP publique et utilise `http://IP:<port>/callback`. Si `publicUrl` est une URL `http://` avec un port (ex. `http://1.2.3.4:25565/callback`), le bot écoute sur ce port.',
      '- `port` : port du serveur web du bot (`20280` par défaut). Plusieurs bots OAuth2 Restore du même manager partagent automatiquement le même port : un seul serveur écoute et chaque bot a son propre chemin de callback (par ex. `/callback/<numero>`). Un autre programme ou un ancien manager ne doit pas utiliser ce port. Le port doit être ouvert et joignable depuis le navigateur des membres. Si l\'hébergeur fournit un port (variable `SERVER_PORT`, panneaux Pterodactyl/KataBump), le bot écoute automatiquement dessus : c\'est le seul port joignable depuis Internet. N\'utilise pas le port 80 sur un hébergeur partage (KataBump, etc.) : il appartient a l\'hébergeur. Si le port est déjà utilisé et que ni `publicUrl` ni `SERVER_PORT` ne sont fournis, le bot essaie automatiquement les ports suivants (`20281`, `20282`...).',
      '- `verifyRoleId` (optionnel) : ID du rôle à donner automatiquement aux membres vérifiés (`/verify`) et rajoutés par `/restore`. Laisse vide pour désactiver. Le bot doit avoir la permission **Gérer les rôles** et son rôle doit être au-dessus du rôle à donner.',
      '- Laisse `clientId` vide : le bot utilise automatiquement son propre ID.',
      '',
      '**Comment ça marche sans HTTPS :**',
      '1. Discord redirige le membre vers le relais HTTPS `' + DEFAULT_RELAY_URL + '` (page statique du dépôt, activé avec GitHub Pages).',
      "2. Le relais renvoie le code vers le callback HTTP du bot (`publicUrl` ou `http://IP:20280/callback`).",
      "3. Le bot échange le code avec Discord en utilisant l'URL du relais. Aucun certificat, tunnel ni reverse proxy n'est nécessaire sur l'hébergeur du bot.",
      '',
      '**3. Redémarrage**',
      'Redémarre le bot après modification. La configuration est relue automatiquement toutes les 5 secondes.',
      '',
      '**Exemple de config.js**',
      '```js\nclientSecret: "SECRET_DE_TON_APPLICATION",\nredirectUri: "",\nrelayUrl: "",\npublicUrl: "",\nport: 20280\n```',
      '',
      '**Option : HTTPS direct (sans relais)**',
      "Renseigne `redirectUri` (ex. `https://mondomaine.fr/callback`) et ajoute la même URL dans Redirects. Le bot servi par un reverse proxy HTTPS ou avec `tlsCert` et `tlsKey` reçoit alors le callback directement. Renseigner `redirectUri` désactive le relais par défaut."
    ].join('\n')
  },
  utilisation: {
    title: 'Tuto - Utilisation',
    body: [
      '**Pour les membres**',
      '1. Un membre lance `/verify` sur un serveur ou en message privé avec le bot, ou utilise le lien déjà partagé. Le lien est unique et le même pour tout le monde : le bot peut le partager une seule fois, chaque membre peut l\'utiliser sans relancer `/verify`.',
      '2. Il clique sur « Autoriser sur Discord » et accepte.',
      '3. La page « Merci ! » confirme que son compte est sauvegardé. Si `verifyRoleId` est renseigné, le rôle de vérification est attribué automatiquement.',
      '4. `/forget` supprime ses données quand il veut.',
      '',
      '**Pour les administrateurs**',
      '1. Invite le bot sur le serveur recréé avec la permission **Créer une invitation** (ou Administrateur).',
      '2. Lance `/restore` : le bot rajoute tous les membres sauvegardés. `/restore membre:@Utilisateur` en ajoute un seul.',
      '3. Le résultat affiche les ajoutés, les déjà présents, les échecs et leurs raisons. Si `verifyRoleId` est renseigné, le rôle de vérification est aussi attribué aux membres ajoutés (le bot a besoin de la permission Gérer les rôles).',
      '4. `/count` affiche le nombre de membres sauvegardés et de jetons expirés (ils sont rafraîchis automatiquement par `/restore`).',
      '5. `/support` ouvre le serveur support. `/mybot` affiche les informations du bot et de l\'abonnement.',
      '',
      '**Bon à savoir**',
      "- Un membre ne peut être ajouté que s'il a fait `/verify` jusqu'au bout.",
      "- Le bot et OAuth2 doivent être la même application Discord.",
      "- Si un membre a retiré son autorisation, il doit relancer `/verify`."
    ].join('\n')
  },
  depannage: {
    title: 'Tuto - Dépannage',
    body: [
      "**`/verify` affiche « Configuration requise »**",
      'Renseigne `clientSecret` dans config.js, puis relance la commande.',
      '',
      "**`/verify` affiche « Adresse publique introuvable »**",
      'Le bot n\'a pas pu détecter son IP publique. Renseigne `publicUrl` dans config.js (ex. `http://1.2.3.4:20280/callback`), vérifie que le port est ouvert et joignable depuis Internet, puis relance `/verify`.',
      '',
      "**`/verify` affiche « Serveur de vérification indisponible »**",
      "Le message indique la cause (port déjà utilisé, port refusé, certificats illisibles). Les bots OAuth2 Restore du même manager partagent automatiquement le même port. Si le port reste refusé, le message indique le processus qui l'utilise (PID et commande sur Linux) : arrête-le ou redémarre l'hébergeur. Si `publicUrl` est renseigné avec un port, ou si l'hébergeur fournit `SERVER_PORT`, le bot doit utiliser ce port. Sinon, le bot essaie automatiquement les ports suivants (`20281`, `20282`...). Ouvre le port utilise sur l'hébergeur. Vérifie aussi `tlsCert` et `tlsKey` si tu les utilises.",
      '',
      "**Le lien renvoie vers `http://IP/callback` et le navigateur affiche « site inconnu » ou « inaccessible »**",
      "Le port 80 est souvent déjà utilisé par l'hébergeur (KataBump, etc.) : le bot ne peut pas le recevoir. Retire `port: 80` de config.js. Si l'hébergeur fournit un port public (variable `SERVER_PORT`), le bot l'utilise automatiquement. Sinon, mets dans `publicUrl` le port ouvert par l'hébergeur, par exemple `http://51.75.118.151:12345/callback` : le bot écoutera sur ce port.",
      '',
      "**Discord affiche « Invalid OAuth2 redirect_uri »**",
      "En mode relais, ajoute exactement `" + DEFAULT_RELAY_URL + "` dans Developer Portal > OAuth2 > Redirects. En mode direct, `redirectUri` doit être identique caractère pour caractère à l'URL dans Redirects.",
      '',
      "**La page du relais affiche « Lien invalide »**",
      'Le lien ne correspond plus au bot (state absent, `clientSecret` changé ou `redirectUri` renseigné). Dans config.js, laisse `redirectUri` et `relayUrl` vides : l\'URL du relais (`' + DEFAULT_RELAY_URL + '`) va seulement dans Developer Portal > OAuth2 > Redirects. Après avoir corrigé config.js, relance `/verify` : le lien obtenu est ensuite le même pour tout le monde. Si `redirectUri` contient l\'URL du relais, la nouvelle version du bot l\'utilise comme relais.',
      '',
      "**Le navigateur n'arrive pas à joindre le bot après le relais**",
      "Le callback HTTP du bot doit être accessible depuis Internet : ouvre le port `port` sur l'hébergeur et renseigne `publicUrl` si besoin. Si le serveur est derrière une box, fais une redirection de port ou utilise un tunnel et mets son URL dans `publicUrl`.",
      '',
      "**`/restore` affiche « jeton OAuth2 invalide ou application différente »**",
      "Le jeton vient d'une autre application que le bot. Laisse `clientId` vide, vérifie que `clientSecret` est celui de l'application du bot, redémarre puis refais `/verify`.",
      '',
      "**`/restore` affiche « permission Créer une invitation manquante »**",
      'Réinvite le bot avec la permission Créer une invitation ou Administrateur.',
      '',
      "**Un membre n'est pas ajoute**",
      "Il n'a pas terminé `/verify` ou il a supprimé son autorisation : il doit relancer `/verify`. Le bot doit être membre du serveur."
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
      .setDescription('Partie à afficher (toutes par défaut)')
      .setRequired(false)
      .addChoices(
        { name: 'Configuration', value: 'config' },
        { name: 'Utilisation', value: 'utilisation' },
        { name: 'Dépannage', value: 'depannage' }
      )),
  execute: async i => {
    const part = i.options.getString('partie');
    if (part && PARTS[part]) return i.reply(build([part]));
    // Un message par partie : ensemble elles dépassent la limite de Discord et la fin était coupée.
    await i.reply(build(['config']));
    await i.followUp(build(['utilisation']));
    return i.followUp(build(['depannage']));
  }
};
