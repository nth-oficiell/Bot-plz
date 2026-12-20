# Ghost backup JS (NexStudio)

Bot Discord de **sauvegarde et restauration de serveur** compatible avec le **Bot Manager**. Toutes les commandes sont des commandes slash et toutes les réponses sont dans des containers **sans couleur d'accent** avec le pied `© NexStudio`. Emojis utilisés : chargement `857273loading` (opérations en cours) et validation `94550discordblurplecheckmark` (opérations réussies).

## Commandes

- `/backup creer [nom]` : sauvegarde la structure du serveur (rôles, catégories, salons, permissions de rôles).
- `/backup lister` : liste les sauvegardes du serveur (10 maximum).
- `/backup info <id>` : affiche les détails d'une sauvegarde.
- `/backup restaurer <id> confirmer:true` : supprime tous les salons puis tous les rôles (sauf @everyone, rôles gérés par une intégration et rôles au-dessus du bot), puis recrée tout depuis la sauvegarde : rôles, hiérarchie, catégories, salons, propriétés et permissions (@everyone, rôles et membres présents) salon par salon. Les opérations sont lancées en parallèle et les positions sont envoyées en un seul appel groupé pour aller vite.
- `/backup supprimer <id>` : supprime une sauvegarde.
- `/backup exporter <id>` : envoie la sauvegarde en fichier JSON.
- `/backup importer <fichier> [nom]` : importe une sauvegarde depuis un fichier JSON (max 2,5 Mo).
- `/help` : aide du bot.
- `/ping` : latence et uptime.

## Permissions

- Toutes les commandes `/backup` demandent la permission Discord **Gérer le serveur** (ou **Administrateur**), vérifiée à l'exécution. Aucun owner/buyer ni contournement.
- Le bot doit avoir les permissions **Gérer les rôles**, **Gérer les salons** et **Voir les salons** pour restaurer. Son rôle doit être au-dessus des rôles à recréer et à supprimer.
- Les permissions de rôle et `@everyone` sont restaurées sur chaque catégorie et chaque salon. Les permissions de membre sont restaurées seulement si le membre est encore présent dans le serveur ; sinon elles sont ignorées et comptées dans le rapport.
- Les rôles gérés par une intégration ne sont pas recréés ; leurs permissions sur les salons sont restaurées seulement s'ils existent déjà dans le serveur cible.

## Données et limites

- Les sauvegardes sont enregistrées **par serveur** dans `data/backups.json` (créé automatiquement, conservé lors des mises à jour).
- Maximum **10 sauvegardes par serveur**, **250 rôles**, **50 catégories** et **500 salons** par sauvegarde.
- Types de salons sauvegardés : texte, annonces, vocal, vocal scène, forum et catégories. Les rôles gérés par une intégration ne sont pas recréés.
- Intents nécessaires : `Guilds` uniquement.

## Fichiers

- `commands/backup.js`, `commands/help.js`, `commands/ping.js` : commandes slash.
- `src/backup.js` : capture, validation et restauration.
- `src/store.js` : stockage JSON par serveur.
- `src/ui.js` : containers Components V2 sans couleur.
- `product.json` : configuration lue par le manager (statut par défaut `Watching /backup`).
