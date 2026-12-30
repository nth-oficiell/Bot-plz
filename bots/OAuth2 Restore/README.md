# Bot OAuth2 Restore (Glow Bots)

Bot Discord compatible avec le **Bot Manager**. Il sauvegarde les membres qui ont accepte via OAuth2 (`/verify`) et permet de les rajouter automatiquement sur un serveur recree (`/restore`).

## Commandes

- `/tuto [partie]` : guide complet (configuration, utilisation, depannage).
- `/verify` : affiche un bouton pour autoriser le bot avec OAuth2. Le lien est unique et le meme pour tout le monde : chaque membre peut l'utiliser sans relancer `/verify`.
- `/restore [membre]` : rajoute tous les membres sauvegardes (ou un seul membre) sur le serveur actuel (administrateur).
- `/count` : nombre de membres sauvegardes et de jetons expires (administrateur).
- `/forget` : supprime les donnees d'un utilisateur.
- `/mybot` : informations du bot et temps restant de l'abonnement.
- `/support` : serveur support.
- `/help` : liste des commandes.

Toutes les reponses sont publiques, dans un container Components V2, sans emoji.

## Fonctionnement sans HTTPS (relais par defaut)

Discord exige une URL de redirection OAuth2 en HTTPS (sauf `localhost`). Pour un hebergeur qui n'a que du HTTP, le bot utilise un **relais HTTPS** :

1. Discord redirige le membre vers la page HTTPS du relais : `https://nth-oficiell.github.io/glow-oauth/oauth.html` (page statique hebergee sur le depot public separe `nth-oficiell/glow-oauth`, publiee par GitHub Pages ; une copie du fichier est dans `docs/oauth.html` du depot de code).
2. Cette page statique renvoie le `code` vers le callback **HTTP** du bot : `publicUrl` si renseigne, sinon `http://<IP publique>:<port>/callback/<numero>` (IP detectee automatiquement).
3. Le bot echange le code avec Discord en utilisant l'URL du relais comme `redirect_uri`. Le `state` contient un jeton stable propre au bot : le meme lien `/verify` fonctionne pour tous les membres, autant de fois que necessaire, sans expiration.

Aucun certificat, tunnel ou reverse proxy n'est necessaire sur l'hebergeur du bot. Le port du bot (`20280` par defaut) doit etre ouvert et joignable depuis le navigateur des membres.

## Configuration

Le manager genere `Buyer/<numero>/config.js` avec les valeurs de `product.json` (`defaults`). Renseignez dans ce fichier :

- `clientSecret` : le secret OAuth2 de **l'application du bot** (Developer Portal > OAuth2).
- `redirectUri` : **laissez vide** pour utiliser le relais HTTPS par defaut. Ne mettez pas l'URL du relais ici : elle va seulement dans Developer Portal > OAuth2 > Redirects. (Si vous l'y mettez quand meme, le bot la traite comme le relais.) Sinon, URL de callback exacte en HTTPS (ex. `https://mondomaine.fr/callback`) pour un mode direct avec reverse proxy.
- `relayUrl` : **laissez vide** pour le relais par defaut (`https://nth-oficiell.github.io/glow-oauth/oauth.html`). Vous pouvez mettre une autre page de relais HTTPS (par ex. hebergee chez vous).
- `publicUrl` (optionnel) : URL HTTP publique du bot, par ex. `http://1.2.3.4:20280/callback`. Si vide, le bot detecte son IP publique et utilise `http://IP:<port>/callback`. A renseigner si le bot est derriere une redirection de port ou un tunnel. Si `publicUrl` est une URL `http://` avec un port (ex. `http://1.2.3.4:25565/callback`), le bot ecoute sur ce port.
- `port` : port du serveur web du callback (20280 par defaut). **Plusieurs bots OAuth2 Restore du meme manager partagent automatiquement le meme port** : un seul serveur ecoute et chaque bot a son propre chemin de callback (par ex. `/callback/<numero>`). Un autre programme (ou un ancien manager) ne doit pas utiliser ce port. **Si l'hebergeur fournit un port public (variable `SERVER_PORT`, panneaux Pterodactyl/KataBump, ou `PORT`), le bot ecoute automatiquement sur ce port** : c'est le seul joignable depuis Internet. Sur ces hebergeurs partages (KataBump, etc.), n'utilisez pas le port 80 : il appartient a l'hebergeur. Si aucun port d'hebergeur n'est fourni et que le port demande est deja utilise, le bot essaie les ports suivants (20281, 20282...) puis un port libre choisi par le systeme. Le port utilise est affiche dans la console au demarrage et dans le lien `/verify`. Si le panneau web du manager écoute déjà sur ce port public, le bot n'ouvre pas de second serveur : ses callbacks passent par le panneau, qui reste donc joignable (site, appli Windows, appli iOS).
- `tlsCert` et `tlsKey` (optionnel) : chemins des certificats et cle pour servir le HTTPS directement depuis le bot (mode direct).
- `verifyRoleId` (optionnel) : ID du role a donner automatiquement aux membres verifies via `/verify` et aux membres ajoutes par `/restore`. Laisser vide pour desactiver. Le bot doit avoir la permission **Gerer les roles** et son role doit etre au-dessus du role a donner.

`clientId` est optionnel : par defaut le bot utilise son propre ID d'application. Ne mettez pas l'ID d'une autre application, sinon Discord refuse d'ajouter les membres.

### A faire une fois dans le Developer Portal

Dans **OAuth2 > Redirects**, ajoutez l'URL du relais :

```
https://nth-oficiell.github.io/glow-oauth/oauth.html
```

Cette page est hebergee sur le depot public separe `nth-oficiell/glow-oauth` (fichier `oauth.html`, GitHub Pages depuis la branche `main`, dossier `/`). Le depot de code des bots peut rester prive : le relais ne contient aucun code source.

### Exemple de config.js (sans HTTPS)

```js
clientSecret: "SECRET_DE_TON_APPLICATION",
redirectUri: "",
relayUrl: "",
publicUrl: "",
port: 20280
```

Les variables d'environnement `CLIENT_SECRET`, `REDIRECT_URI`, `RELAY_URL`, `PUBLIC_URL`, `PORT`, `TLS_CERT` et `TLS_KEY` sont aussi acceptees.

### Mode direct HTTPS (optionnel)

Pour vous passer du relais : renseignez `redirectUri` (ex. `https://mondomaine.fr/callback`), ajoutez la meme URL dans Redirects, et placez un reverse proxy HTTPS devant le port du bot (ou renseignez `tlsCert` et `tlsKey`). Renseigner `redirectUri` desactive le relais par defaut.

## Role de verification

Si `verifyRoleId` est renseigne dans `config.js` :

- Apres un `/verify` reussi (page « Merci ! »), le role est attribue dans chaque serveur du bot ou l'utilisateur est membre et ou le role existe. La page l'indique si le role a ete donne.
- Pendant `/restore`, le role est attribue a chaque membre ajoute ou deja present. Le resultat affiche `Role de verification attribue` et, si besoin, `Roles non attribues`.
- L'attribution du role ne fait jamais echouer `/verify` ni `/restore`. Si elle echoue, verifiez que le bot a la permission **Gerer les roles** et que son role est au-dessus du role a donner.

## Depannage de `/verify`

- **« Serveur de verification indisponible »** : le message indique la cause (port deja utilise, port refuse, certificats illisibles). Si `publicUrl` est renseigne avec un port, ou si l'hebergeur fournit `SERVER_PORT`, le bot doit utiliser ce port : liberez-le ou changez la configuration. Sinon, le bot essaie automatiquement les ports suivants (`20281`, `20282`...). Ouvrez le port utilise sur l'hebergeur. Le serveur web est ferme automatiquement quand le bot s'arrete ou redemarre.
- **Le lien renvoie vers `http://IP/callback` et le navigateur affiche « site inconnu » ou « inaccessible »** : le port 80 est souvent reserve par l'hebergeur (KataBump, etc.). Retirez `port: 80` de `config.js`. Si l'hebergeur fournit un port public (`SERVER_PORT`), le bot l'utilise automatiquement. Sinon, mettez dans `publicUrl` le port ouvert par l'hebergeur (ex. `http://51.75.118.151:12345/callback`) : le bot ecoutera sur ce port. Relancez `/verify` apres correction.
- **La page du relais affiche « Lien invalide »** : le `state` est absent ou ne correspond plus au bot (`clientSecret` change ou `redirectUri` renseigne dans `config.js`). Laissez `redirectUri` et `relayUrl` vides : l'URL du relais va seulement dans Developer Portal > OAuth2 > Redirects. Apres correction, relancez `/verify` : le lien obtenu est ensuite le meme pour tout le monde.

## Pourquoi `/restore` echoue

- **Application differente** : le jeton OAuth2 doit etre delivre par la meme application que le token du bot. Sinon Discord repond `50025 Invalid OAuth2 access token`. `/verify` utilise maintenant automatiquement l'ID du bot.
- **Secret invalide** : `clientSecret` doit etre celui de l'application du bot.
- **URL de redirection** : en mode relais, l'URL du relais doit etre identique caractere pour caractere au Developer Portal. En mode direct, `redirectUri` doit etre identique et pointer vers le serveur web du bot. Le bot doit etre redemarre ou la configuration relue (5 s) avant `/verify`.
- **Adresse publique** : le navigateur du membre doit pouvoir joindre `publicUrl` (ou `http://IP:port/callback`). Ouvrez le port sur l'hebergeur ou renseignez `publicUrl`.
- **Lien invalide** : le lien ne correspond plus au bot (`clientSecret` change ou configuration modifiee). Relancez `/verify`.
- **Permission manquante** : le bot doit etre membre du serveur avec la permission **Creer une invitation** (ou Administrateur). Pour le role de verification (`verifyRoleId`), il lui faut aussi **Gerer les roles**.
- **Port deja utilise** : tous les bots OAuth2 Restore du meme manager partagent automatiquement le port (chacun avec son chemin `/callback/<numero>`). Si le port est quand meme refuse, le message indique le processus qui l'utilise (PID et commande sur Linux) : arretez ce processus ou redemarrez l'hebergeur. Le bot reessaie aussi quelques secondes si un ancien processus est en train de se fermer.
- **Membre non sauvegarde** : seuls les membres qui ont fait `/verify` jusqu'au bout (page « Merci ! ») peuvent etre rajoutes.

## Donnees

Les membres sauvegardes sont stockes dans `data/members.json` (conserve lors des mises a jour).

## Intents

Aucun intent privilegie n'est necessaire, seulement `Guilds`.
