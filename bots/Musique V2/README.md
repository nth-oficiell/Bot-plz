# Bot Musique (Glow Bots)

Bot Discord de musique **perso** (produit privé du Bot Manager, pas un bot public). La musique passe par **Lavalink** (serveur audio externe compatible Lavalink v4) : le bot Discord envoie seulement les commandes au serveur Lavalink, qui cherche et diffuse l'audio (YouTube, SoundCloud, etc.). Plus besoin de `yt-dlp`, `FFmpeg` ni `@discordjs/voice` sur l'hébergeur.

## Ce que le bot sait faire

- Recherche par titre/artiste (`/play recherche:daft punk instant crush`) ou lecture d'un lien (`/play recherche:https://www.youtube.com/watch?v=...`).
- Si la recherche YouTube ne donne rien, le bot essaie automatiquement **SoundCloud**.
- File d'attente par serveur, boucle (désactivée, musique ou file), mélange, volume, retrait et vidage de la file.
- Déconnexion automatique après 2 minutes sans musique.
- Serveurs Lavalink **publics** par défaut (aucune configuration). Tu peux utiliser ton propre serveur Lavalink avec `lavalinkHost` (voir Configuration).
- Les playlists ne sont pas prises en charge : seul le premier résultat ou la vidéo du lien est joué.

## Commandes (toutes en slash)

Tape `/` dans Discord pour les voir. `/help` les affiche sous forme de commandes cliquables.

- `/play recherche:<titre ou lien>` : rejoins ton salon vocal et joue la musique, ou l'ajoute à la file.
- `/search recherche:<titre>` : propose jusqu'à 5 résultats (boutons) et joue celui que tu choisis.
- `/pause` / `/resume` : met en pause / reprend la lecture.
- `/skip` : passe à la musique suivante.
- `/back` : revient à la musique précédente (historique).
- `/jump position:<n>` : passe directement à la musique en position `n` de la file.
- `/seek position:<mm:ss ou secondes>` : déplace la lecture dans la musique en cours.
- `/stop` : arrête tout et quitte le salon vocal.
- `/queue` : affiche la file d'attente.
- `/nowplaying` : affiche la musique en cours.
- `/history` : affiche les dernières musiques jouées.
- `/lyrics` : affiche les paroles de la musique en cours (via [lrclib.net](https://lrclib.net), gratuit et sans clé).
- `/loop [mode]` : règle la boucle (désactivée, musique, file).
- `/shuffle` : mélange la file.
- `/filter [type]` : applique un filtre audio (basses boostées, nightcore, vaporwave, karaoké, audio 8D, vibrato, trémolo). Rechoisir le même filtre l'éteint.
- `/volume niveau:<0-100>` : règle le volume (100 % par défaut).
- `/remove position:<n>` : retire une musique de la file.
- `/clear` : vide la file.
- `/save` : t'envoie la musique en cours en message privé.
- `/help`, `/ping`, `/support` (`https://discord.gg/qc66WNmGfx`).
- `/mybot` : abonnement et bouton **Inviter** (propriétaire uniquement).
- `/controller [salon]` : envoie dans un salon un panneau de boutons persistant (précédent, lecture/pause, suivant, stop, volume, mélanger, boucle, file, en cours, paroles, sauver). Réservée aux membres avec la permission **Gérer les messages**.

Les réponses utilisent les Components V2 de Discord. Les commandes de contrôle demandent d'être dans le même salon vocal que le bot ; `/save` et `/history` n'ont pas cette contrainte. La file est limitée à 100 musiques.

La liste « Commandes » du profil du bot (comme sur FlaviBot) est remplie automatiquement par Discord à partir des commandes slash les plus utilisées.

## Configuration

Le manager copie `bots/Musique` dans `Buyer/<numero>/` et génère `config.js` à partir de `product.json` :

- `lavalinkHost` : adresse du serveur Lavalink (vide = serveurs publics par défaut).
- `lavalinkPort` : port du serveur Lavalink (2333 par défaut).
- `lavalinkPassword` : mot de passe (`authorization`) du serveur Lavalink.
- `lavalinkSecure` : `true` si le serveur utilise `https` / `wss` (false par défaut). Avec `lavalinkSecure: true`, le port doit être `443` (utilise un proxy HTTPS comme Nginx ou Caddy devant ton serveur Lavalink). Sinon laisse `lavalinkSecure: false` avec le port de ton serveur (`2333` par défaut).

Exemple pour ton propre serveur Lavalink dans `Buyer/<numero>/config.js` :

```js
module.exports = {
  lavalinkHost: 'lavalink.mon-domaine.com',
  lavalinkPort: 443,
  lavalinkPassword: 'mon-mot-de-passe',
  lavalinkSecure: true, // port 443 obligatoire si true
  // ...
};
```

Serveurs Lavalink publics utilisés si `lavalinkHost` est vide, dans l'ordre :

- `lava-v4.millohost.my.id:443` (secure, mot de passe : `https://discord.gg/mjS5J2K3ep`)
- `lavalinkv4.serenetia.com:443` (secure, mot de passe : `https://seretia.link/discord`)

Le bot se connecte au premier serveur disponible et bascule sur l'autre si besoin (recherche et lecture comprises). Ces serveurs publics sont partagés : Serenetia limite les connexions (code 4000, « limite de connexions du serveur public ») et peut refuser ou couper la connexion ; MilloHost peut aussi être lent ou indisponible par moments. Chaque serveur se reconnecte automatiquement (toutes les 10 s pour MilloHost, toutes les 60 s pour Serenetia) et les logs sont limités (un message toutes les 30 s) pour ne pas remplir les logs. Pour un usage sérieux et fiable, installe ton propre serveur Lavalink (Java 17+, dépôt `lavalink-devs/Lavalink`, version 4) et renseigne les 4 champs ci-dessus.

### Intents à activer (Developer Portal du bot)

- Plus besoin du **Message Content Intent** : le bot n'utilise que des commandes slash.
- **Server Members Intent** (demandé par le produit ; utile pour les permissions/membres).
- **Guild Voice States** est fourni par la bibliothèque et déjà déclaré dans `product.json`.
- Le bot doit avoir la permission **Voir les salons, Se connecter et Parler** dans les salons vocaux où il doit jouer.

## Prérequis et limites

- **Node.js 22 ou plus récent** recommandé (testé avec Node 24) et `npm install` à la racine du manager : il installe `lavalink-client` (et `ws`). Aucune compilation native n'est nécessaire.
- Un serveur Lavalink v4 accessible (les serveurs publics par défaut, ou le tien) avec les sources `youtube` et `soundcloud`.
- Les vidéos privées, supprimées, réservées aux membres ou avec vérification d'âge ne peuvent pas être lues.
- Un seul serveur vocal à la fois par serveur (une file par serveur).

## Dépannage

- **`Aucun serveur Lavalink connecte pour le moment`** : attends quelques secondes et relance `/play`. Si le message reste, le serveur public est peut-être hors ligne ou a fermé la connexion : regarde les logs (`Lavalink deconnecte ... limite de connexions du serveur public (4000)`, `connexion TLS interrompue`, `serveur indisponible (502)`) et configure ton propre serveur avec `lavalinkHost` / `lavalinkPort` / `lavalinkPassword` / `lavalinkSecure` dans `Buyer/<numero>/config.js`, puis redémarre le bot. Un serveur public ne garantit pas la disponibilité.
- **`La source demande une connexion (YouTube bloque le serveur Lavalink)`** : YouTube bloque l'adresse IP du serveur Lavalink public. Le bot essaie SoundCloud automatiquement ; sinon utilise ton propre serveur Lavalink avec des cookies YouTube (`youtube` + `plugins` dans la config Lavalink).
- **`Le bot ne rejoint pas le vocal`** : vérifie les permissions **Se connecter** et **Parler** du bot dans le salon.
- **`Aucun son`** : vérifie `/volume`, que le bot n'est pas en pause, et que le serveur Lavalink est connecte (regarde les logs du manager : `[musique] Lavalink connecte : ...`).
