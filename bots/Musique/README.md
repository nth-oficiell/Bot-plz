# Bot Musique (NexStudio)

Bot Discord de musique **perso** (produit privé du Bot Manager, pas un bot public). La musique vient de **YouTube** : recherche et lecture audio avec `yt-dlp` + `@discordjs/voice`. Aucune API Spotify n'est nécessaire.

## Pourquoi pas l'API Spotify ?

L'API Spotify ne permet pas de diffuser (streamer) l'audio : elle donne seulement les métadonnées (titre, artiste, pochette). Pour jouer de la musique dans un salon vocal Discord, le bot utilise donc YouTube via `yt-dlp` (binaire installé avec la dépendance npm `youtube-dl-exec`).

## Ce que le bot sait faire

- Recherche par titre/artiste (`+play daft punk instant crush`) ou lecture d'un lien (`+play https://www.youtube.com/watch?v=...`).
- File d'attente par serveur, boucle (désactivée, musique ou file), mélange, volume, retrait et vidage de la file.
- Déconnexion automatique après 2 minutes sans musique.
- Aucun FFmpeg requis : le bot demande à `yt-dlp` un flux audio **Opus/WebM** et le passe directement à `@discordjs/voice`.

## Commandes (préfixe `+` par défaut)

Le préfixe se règle dans `Buyer/<numero>/config.js` (`prefix`).

- `+play <titre ou lien>` (alias `+p`) : rejoins ton salon vocal et joue la musique, ou l'ajoute à la file.
- `+pause` / `+resume` : met en pause / reprend la lecture.
- `+skip` (alias `+s`) : passe à la musique suivante.
- `+stop` (alias `+leave`) : arrête tout et quitte le salon vocal.
- `+queue` (alias `+q`) : affiche la file d'attente.
- `+nowplaying` (alias `+np`) : affiche la musique en cours.
- `+loop [off|track|queue]` : règle la boucle.
- `+shuffle` : mélange la file.
- `+volume <0-100>` : règle le volume (100 % par défaut).
- `+remove <position>` : retire une musique de la file.
- `+clear` : vide la file.
- `+help`, `+ping`, `+support` (`https://discord.gg/qc66WNmGfx`).

Les commandes de contrôle demandent d'être dans le même salon vocal que le bot. La file est limitée à 100 musiques.

La seule commande slash est `/mybot` (abonnement et bouton **Inviter**).

## Configuration

Le manager copie `bots/Musique` dans `Buyer/<numero>/` et génère `config.js` à partir de `product.json` :

- `prefix` : préfixe des commandes (`+` par défaut).
- `cookiesFile` : chemin optionnel d'un fichier `cookies.txt` (format Netscape) pour YouTube. Si vide, le bot cherche `Buyer/<numero>/cookies.txt`.

### Intents à activer (Developer Portal du bot)

- **Message Content Intent** (obligatoire pour les commandes à préfixe).
- **Server Members Intent** (demandé par le produit ; utile pour les permissions/membres).
- Le bot doit avoir la permission **Voir les salons, Se connecter et Parler** dans les salons vocaux où il doit jouer.

## Prérequis et limites

- **Node.js 22 ou plus récent** recommandé (testé avec Node 24) et `npm install` à la racine du manager : il installe `@discordjs/voice`, `youtube-dl-exec` (avec le binaire `yt-dlp`), `opusscript` et `libsodium-wrappers`. Aucune compilation native n'est nécessaire.
- **Vérification YouTube** : YouTube peut répondre `Sign in to confirm you're not a bot` sur certaines adresses IP (VPS, hébergeurs). Dans ce cas, exporte les cookies d'un navigateur connecté dans un fichier `cookies.txt` (format Netscape) placé dans le dossier du bot, ou renseigne `cookiesFile` dans `config.js`. Les cookies expirent avec le temps : il faut les renouveler.
- Les vidéos privées, supprimées ou réservées aux membres ne peuvent pas être lues.
- Seuls les formats audio **Opus/WebM** sont lus (pas de FFmpeg). Une vidéo sans ce format affiche un message d'erreur clair.
- Les playlists ne sont pas prises en charge : seul le premier résultat ou la vidéo du lien est joué.
- Un seul serveur vocal à la fois par serveur (une file par serveur).

## Dépannage

- **`yt-dlp est introuvable`** : lance `npm install` à la racine du manager (le binaire est dans `node_modules/youtube-dl-exec/bin/yt-dlp`) ou définis `YTDLP_PATH`.
- **`Sign in to confirm you're not a bot`** : ajoute `cookies.txt` (voir plus haut).
- **Le bot ne rejoint pas le vocal** : vérifie les permissions **Se connecter** et **Parler** du bot dans le salon.
- **Aucun son** : vérifie `+volume`, que le bot n'est pas en pause, et que le flux n'a pas été coupé (relance `+play`).
