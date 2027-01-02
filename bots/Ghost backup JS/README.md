# Ghost backup JS (Glow Bots)

Bot Discord de **sauvegarde et restauration de serveur** compatible avec le **Bot Manager**. Toutes les commandes sont des commandes slash et toutes les réponses sont dans des containers **sans couleur d'accent** avec le pied `© Glow Bots`. Emojis utilisés : chargement `857273loading` (opérations en cours) et validation `94550discordblurplecheckmark` (opérations réussies).

## Commandes

- `/backup creer [nom]` : ouvre le panneau **Nouvelle sauvegarde** (voir plus bas) pour choisir les modules à sauvegarder puis lancer la création. Une création toutes les 25 min par utilisateur.
- `/backup lister` : liste tes sauvegardes (10 maximum).
- `/backup info <id>` : affiche les détails d'une sauvegarde.
- `/backup comparer <id>` : montre ce qui reviendrait, disparaîtrait ou changerait, sans rien modifier.
- `/backup restaurer <id> confirmer:true` : supprime tous les salons puis tous les rôles (sauf @everyone, rôles gérés par une intégration et rôles au-dessus du bot), puis recrée tout depuis la sauvegarde : rôles, hiérarchie, catégories, salons, propriétés et permissions (@everyone, rôles et membres présents) salon par salon, puis les messages. Les opérations sont lancées en parallèle et les positions sont envoyées en un seul appel groupé pour aller vite.
- `/backup supprimer <id>` : supprime une sauvegarde.
- `/backup exporter <id>` : envoie la sauvegarde en fichier JSON.
- `/backup importer <fichier> [nom]` : importe une sauvegarde depuis un fichier JSON (max 2,5 Mo).
- `/help` : aide du bot.
- `/ping` : latence et uptime.

## Panneau Nouvelle sauvegarde

`/backup creer` affiche un panneau (visible par toi seul) avec un menu déroulant à choix multiple, le nombre de parties cochées, un bouton Retour (affiche l’aide) et le bouton **Créer la sauvegarde**. Pendant la création, chaque module passe de l'emoji de chargement à l'emoji de validation, puis le récapitulatif affiche l'ID, la date, la taille et la durée. Le panneau expire après 10 min d'inactivité. Les interactions sont gérées par un collector dans la commande : aucun routage de composants à ajouter dans le manager.

| Module | Sauvegardé | Restauration |
|---|---|---|
| Salons | salons, propriétés, permissions | supprime les salons puis les recrée |
| Paramètres | nom, icône, vérification, notifications, AFK | applique les valeurs |
| Catégories | catégories et permissions | supprime les catégories puis les recrée |
| Rôles | rôles, permissions, hiérarchie | supprime les rôles puis les recrée |
| Membres | rôles de chaque membre (1000 max, hors bots) | redonne les rôles aux membres encore présents |
| Bannis | liste des bannis (1000 max) | ajoute les bannissements (ne débannit personne) |
| Émojis | émojis personnalisés | supprime les émojis puis les recrée |
| Stickers | stickers (hors Lottie) | supprime les stickers puis les recrée |
| Messages | messages des salons texte/annonces et posts de forum (contenu, auteur, avatar, pièces jointes) | recrée les posts de forum, puis envoie les messages |

Un module non sélectionné n'est jamais touché à la restauration. Un module qui échoue à la création (permission ou intent manquant) est retiré de la sauvegarde et signalé dans le récapitulatif. Les anciennes sauvegardes (sans champ `modules`) sont lues comme Rôles + Catégories + Salons. Seules les images hébergées par Discord (`cdn.discordapp.com`, `media.discordapp.net`) sont téléchargées lors d'une restauration ou d'un import.

### Messages et posts de forum

- Les messages sont lus par l'API REST : aucun intent n'est ajouté au client (`Guilds` uniquement). Le contenu exige l'option **Message Content Intent** activée dans le Developer Portal du bot (onglet Bot). Sans elle, le module Messages échoue avec un message clair et les autres modules continuent.
- Un post de forum est recréé comme un nouveau post (titre + premier message), puis les messages suivants sont ajoutés comme réponses du post. Seuls les posts publics actifs et archivés sont lus.
- Les messages sont renvoyés avec un webhook temporaire nommé `Ghost Backup` pour garder le pseudo et l'avatar de l'auteur, puis le webhook est supprimé. Si le bot ne peut pas créer de webhook, les messages sont envoyés par le bot avec le pseudo de l'auteur en préfixe.
- Pour une restauration propre des messages, sélectionne **Salons + Messages** : Salons recrée les salons vides, puis Messages remet les messages dedans. Si Messages est restauré sans Salons, les messages s'ajoutent aux salons existants.
- Limites : 500 messages par sauvegarde, 200 par salon, 100 par post, 50 posts par forum, 5 pièces jointes par message (2 Mo max par fichier). Les messages système et les messages sans contenu ni pièce jointe ni embed sont ignorés.

## Permissions

- Toutes les commandes `/backup` demandent la permission Discord **Gérer le serveur** (ou **Administrateur**), vérifiée à l'exécution. Aucun owner/buyer ni contournement.
- Le bot doit avoir les permissions **Gérer les rôles**, **Gérer les salons** et **Voir les salons** pour restaurer. Son rôle doit être au-dessus des rôles à recréer et à supprimer.
- Selon les modules : **Bannir des membres** (Bannis), **Gérer les expressions** (Émojis, Stickers), **Gérer le serveur** (Paramètres), **Gérer les rôles** (Membres), **Voir l'historique des salons**, **Envoyer des messages**, **Gérer les webhooks** et **Créer des posts publics** (Messages). Le module Membres demande l'option **Server Members Intent** activée dans le Developer Portal (le code utilise l'API REST, sans ajouter d'intent au client). Le module Messages demande l'option **Message Content Intent** (également sans intent ajouté au client).
- Les permissions de rôle et `@everyone` sont restaurées sur chaque catégorie et chaque salon. Les permissions de membre sont restaurées seulement si le membre est encore présent dans le serveur ; sinon elles sont ignorées et comptées dans le rapport.
- Les rôles gérés par une intégration ne sont pas recréés ; leurs permissions sur les salons sont restaurées seulement s'ils existent déjà dans le serveur cible.

## Données et limites

- Les sauvegardes sont enregistrées **par utilisateur** dans `data/backups.json` (créé automatiquement, conservé lors des mises à jour).
- Maximum **10 sauvegardes par utilisateur**, **250 rôles**, **50 catégories** et **500 salons** par sauvegarde, **500 messages** par sauvegarde.
- Types de salons sauvegardés : texte, annonces, vocal, vocal scène, forum et catégories. Les rôles gérés par une intégration ne sont pas recréés.
- Intents nécessaires : `Guilds` uniquement. Options Developer Portal utiles : **Server Members Intent** (module Membres) et **Message Content Intent** (module Messages).

## Fichiers

- `commands/backup.js`, `commands/help.js`, `commands/ping.js` : commandes slash.
- `src/backup.js` : capture, validation et restauration par module.
- `src/modules.js` : liste des 9 modules.
- `src/panel.js` : panneau Nouvelle sauvegarde et écran de progression.
- `src/store.js` : stockage JSON par utilisateur.
- `src/ui.js` : containers Components V2 sans couleur.
- `product.json` : configuration lue par le manager (statut par défaut `Watching /backup`).
