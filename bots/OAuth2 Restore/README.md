# Bot OAuth2 Restore (NexStudio)

Bot Discord compatible avec le **Bot Manager**. Il sauvegarde les membres qui ont accepte via OAuth2 (`/verify`) et permet de les rajouter automatiquement sur un serveur recree (`/restore`).

## Commandes

- `/tuto [partie]` : guide complet (configuration, utilisation, depannage).
- `/verify` : affiche un bouton pour autoriser le bot avec OAuth2 (l'utilisateur accepte une fois).
- `/restore [membre]` : rajoute tous les membres sauvegardes (ou un seul membre) sur le serveur actuel (administrateur).
- `/count` : nombre de membres sauvegardes et de jetons expires (administrateur).
- `/forget` : supprime les donnees d'un utilisateur.
- `/support` : serveur support.
- `/help` : liste des commandes.

Toutes les reponses sont publiques, dans un container Components V2, sans emoji.

## Configuration

Le manager genere `Buyer/<numero>/config.js` avec les valeurs de `product.json` (`defaults`). Renseignez dans ce fichier :

- `clientSecret` : le secret OAuth2 de **l'application du bot** (Developer Portal > OAuth2).
- `redirectUri` : l'URL de callback exacte, par exemple `https://mondomaine.fr/callback` (a ajouter aussi dans le Developer Portal, onglet OAuth2 > Redirects). Discord refuse `http://` sauf pour `localhost`.
- `port` : port du serveur web du callback (20280 par defaut). C'est le port interne : avec un reverse proxy HTTPS, il peut rester different du port public.
- `tlsCert` et `tlsKey` (optionnel) : chemins des certificats et cle pour servir le HTTPS directement depuis le bot.
- `verifyRoleId` (optionnel) : ID du role a donner automatiquement aux membres verifies via `/verify` et aux membres ajoutes par `/restore`. Laisser vide pour desactiver. Le bot doit avoir la permission **Gerer les roles** et son role doit etre au-dessus du role a donner.

`clientId` est optionnel : par defaut le bot utilise son propre ID d'application. Ne mettez pas l'ID d'une autre application, sinon Discord refuse d'ajouter les membres.

Les variables d'environnement `CLIENT_SECRET`, `REDIRECT_URI`, `PORT`, `TLS_CERT` et `TLS_KEY` sont aussi acceptees.

## Role de verification

Si `verifyRoleId` est renseigne dans `config.js` :

- Apres un `/verify` reussi (page « Merci ! »), le role est attribue dans chaque serveur du bot ou l'utilisateur est membre et ou le role existe. La page l'indique si le role a ete donne.
- Pendant `/restore`, le role est attribue a chaque membre ajoute ou deja present. Le resultat affiche `Role de verification attribue` et, si besoin, `Roles non attribues`.
- L'attribution du role ne fait jamais echouer `/verify` ni `/restore`. Si elle echoue, verifiez que le bot a la permission **Gerer les roles** et que son role est au-dessus du role a donner.

## Pourquoi `/restore` echoue

- **Application differente** : le jeton OAuth2 doit etre delivre par la meme application que le token du bot. Sinon Discord repond `50025 Invalid OAuth2 access token`. `/verify` utilise maintenant automatiquement l'ID du bot.
- **Secret invalide** : `clientSecret` doit etre celui de l'application du bot.
- **URL de redirection** : `redirectUri` doit etre identique caractere pour caractere au Developer Portal, en HTTPS, et pointer vers le serveur web du bot (reverse proxy ou `tlsCert`/`tlsKey`). Le bot doit etre redemarre ou la configuration relue (5 s) avant `/verify`.
- **Permission manquante** : le bot doit etre membre du serveur avec la permission **Creer une invitation** (ou Administrateur). Pour le role de verification (`verifyRoleId`), il lui faut aussi **Gerer les roles**.
- **Port deja utilise** : un seul bot OAuth2 Restore peut ecouter sur un meme port. Chaque bot doit avoir son propre `port`.
- **Membre non sauvegarde** : seuls les membres qui ont fait `/verify` jusqu'au bout (page « Merci ! ») peuvent etre rajoutes.

## Donnees

Les membres sauvegardes sont stockes dans `data/members.json` (conserve lors des mises a jour).

## Intents

Aucun intent privilegie n'est necessaire, seulement `Guilds`.
