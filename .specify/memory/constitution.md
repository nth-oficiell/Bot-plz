# Glow Bots Constitution

## Core Principles

### I. Un seul manager, tous les bots dedans
Tous les bots tournent dans le processus du manager Node (discord.js v14). `utils/runner.js` charge
`commands/` et `events/` de chaque bot, copie chaque bot client dans son dossier d'acheteur avec un
`config.js` généré. Une nouvelle fonction passe par cette structure, sans second processus.

### II. Présentation du bot Gestion (NON NÉGOCIABLE)
Tout nouvel ajout du bot Gestion est un container avec la même présentation que le reste du bot
(helper `card` dans `bots/Gestion/src/ui.js` : titre, trait, texte), sans couleur. Les emojis perso sont
ajoutés à l'envoi par `utils/decor.js` dans tous les bots : ne pas en écrire dans les textes du code. Un
texte écrit par un client part sans icône ajoutée (`globalThis.__glowBrut`).
Les jeux avec plateau s'affichent en image. `+rolemenu` reste tel quel ; `+msgrole` est séparé.
Les commandes slash et préfixe partagent le même catalogue.

### III. Sécurité (NON NÉGOCIABLE)
Ne jamais afficher, écrire ni committer un token ou la clé privée de signature de l'appli.
Aucune aide ni modification sur les bots Raid, Dmall, Everyone et Boost.
Les permissions owner passent par `utils/botowners.js` et les owners du manager.

### IV. Appli Windows indépendante
L'appli (`appli/source/`, Rust, egui, rastériseur logiciel) n'utilise que l'API du manager, sans
moteur web ni code du site. Une fonction du panel web est faite deux fois (site et appli).
Chaque version de l'appli est signée et publiée dans `appli/`.

### V. Simple et léger
Le serveur a 4,4 Go de mémoire et 24 Go de disque. Pas de nouvelle dépendance sans raison,
pas de processus en plus, données dans `data/` en JSON.

## Contraintes

- Node.js, discord.js v14, pureimage pour les images. Panel web : `utils/webpanel.js` + `web/`
  (anglais via `web/i18n-en.js`).
- Les modules par serveur passent par `utils/guildconf.js`.
- Textes visibles en français, avec traduction anglaise pour le panel et l'appli.

## Workflow

- Une branche `claude/<sujet>` et une PR par lot, partant de `main` à jour. Pas de force-push.
- La propriétaire a donné son accord permanent pour fusionner directement après vérification.
- Vérifier avant de fusionner (`node -e` sur les modules touchés, `cargo test` pour l'appli).
- Après un changement de bot ou du manager : `/sync` puis redémarrer le manager.

## Governance

Cette constitution passe avant les autres pratiques. Toute modification se fait par PR et met à
jour la version ci-dessous. Le guide d'exécution est `CLAUDE.md`.

**Version**: 1.1.0 | **Ratified**: 2026-12-26 | **Last Amended**: 2027-01-02
