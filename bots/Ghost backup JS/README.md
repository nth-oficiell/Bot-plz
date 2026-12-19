# Ghost backup JS (NexStudio)

Bot Discord de **sauvegarde et restauration de serveur** compatible avec le **Bot Manager**. Toutes les commandes sont des commandes slash et toutes les réponses sont dans des containers **gris** (`#99AAB5`) avec le pied `© NexStudio`, sans émoji.

## Commandes

- `/backup creer [nom]` : sauvegarde la structure du serveur (rôles, catégories, salons, permissions de rôles).
- `/backup lister` : liste les sauvegardes du serveur (10 maximum).
- `/backup info <id>` : affiche les détails d'une sauvegarde.
- `/backup restaurer <id> confirmer:true` : recrée les rôles, catégories et salons manquants et applique les permissions de rôles. Les éléments existants ne sont pas supprimés.
- `/backup supprimer <id>` : supprime une sauvegarde.
- `/backup exporter <id>` : envoie la sauvegarde en fichier JSON.
- `/backup importer <fichier> [nom]` : importe une sauvegarde depuis un fichier JSON (max 2,5 Mo).
- `/help` : aide du bot.
- `/ping` : latence et uptime.

## Permissions

- Toutes les commandes `/backup` demandent la permission Discord **Gérer le serveur** (ou **Administrateur**), vérifiée à l'exécution. Aucun owner/buyer ni contournement.
- Le bot doit avoir les permissions **Gérer les rôles**, **Gérer les salons** et **Voir les salons** pour restaurer. Son rôle doit être au-dessus des rôles à recréer.
- Les permissions de membre sur les salons ne sont pas restaurées ; seules les permissions de rôles et `@everyone` le sont.

## Données et limites

- Les sauvegardes sont enregistrées **par serveur** dans `data/backups.json` (créé automatiquement, conservé lors des mises à jour).
- Maximum **10 sauvegardes par serveur**, **250 rôles**, **50 catégories** et **500 salons** par sauvegarde.
- Types de salons sauvegardés : texte, annonces, vocal, vocal scène, forum et catégories. Les rôles gérés par une intégration ne sont pas recréés.
- Intents nécessaires : `Guilds` uniquement.

## Fichiers

- `commands/backup.js`, `commands/help.js`, `commands/ping.js` : commandes slash.
- `src/backup.js` : capture, validation et restauration.
- `src/store.js` : stockage JSON par serveur.
- `src/ui.js` : containers gris Components V2.
- `product.json` : configuration lue par le manager (statut par défaut `Watching /backup`).
