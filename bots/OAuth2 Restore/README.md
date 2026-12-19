# Bot OAuth2 Restore (NexStudio)

Bot Discord compatible avec le **Bot Manager**. Il sauvegarde les membres qui ont accepte via OAuth2 (`/verify`) et permet de les readd automatiquement sur un serveur recree (`/restore`).

## Commandes

- `/verify` : donne le lien d'autorisation OAuth2 (l'utilisateur accepte une fois).
- `/forget` : supprime les donnees d'un utilisateur.
- `/count` : nombre de membres sauvegardes (administrateur).
- `/restore` : readd tous les membres sauvegardes sur le serveur actuel (administrateur).

## Configuration

Le manager genere `Buyer/<numero>/config.js` avec les valeurs de `product.json` (`defaults`). Renseignez dans ce fichier :

- `clientId` : l'ID de l'application Discord (Developer Portal).
- `clientSecret` : le secret OAuth2 de l'application.
- `redirectUri` : l'URL de callback, par exemple `https://mondomaine.fr/callback` (a ajouter aussi dans le Developer Portal, onglet OAuth2 > Redirects).
- `port` : port du serveur web du callback (8080 par defaut).

Les variables d'environnement `CLIENT_ID`, `CLIENT_SECRET`, `REDIRECT_URI` et `PORT` sont aussi acceptees.

## Donnees

Les membres sauvegardes sont stockes dans `data/members.json` (conserve lors des mises a jour).

## Intents

Aucun intent privilegie n'est necessaire, seulement `Guilds`.
