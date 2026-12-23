# Bot Raid — simulation (Glow Bots)

Bot Discord **public** de farce : il imite un bot raid, mais **tout est faux**. Aucune action réelle n'est effectuée sur le serveur : aucun membre n'est banni, expulsé ou contacté, aucun salon, rôle, pseudo, nom de serveur ou webhook n'est modifié. Le bot envoie seulement des messages de simulation dans le salon où la commande est tapée.

## Commandes (préfixe `+` par défaut)

- `+tools` (ou `+help`) : affiche le panneau des commandes de simulation.
- `+raid [message]` : simule la suppression des salons, la création de 25 salons, 40 messages par salon et le bannissement de tous les membres.
- `+nuke` (ou `+destroy`) : simule la suppression et la recréation des salons, le spam, la suppression des rôles et le bannissement des membres.
- `+spam [message]` : simule 40 messages envoyés dans chaque salon.
- `+banall` : simule le bannissement de tous les membres.
- `+kickall` : simule l'expulsion de tous les membres.
- `+dmall [message]` : simule un message privé à tous les membres.
- `+delroles` : simule la suppression de tous les rôles.
- `+servername <nom>` : simule le changement du nom du serveur.
- `+massnick <pseudo>` : simule le changement du pseudo des membres.

Chaque réponse commence par `💥 SIMULATION` et se termine par « Aucune action réelle ». Les mentions sont désactivées : la commande ne peut pinger personne.

## Permissions

- **Utilisateur** : `+tools` / `+help` sont ouverts à tous. Les autres commandes demandent la permission **Gérer le serveur** (ou Administrateur), ou sont réservées au propriétaire du bot (`ownerId`).
- **Bot** : seulement **Voir les salons** et **Envoyer des messages**. Aucune permission dangereuse n'est nécessaire (pas d'Administrateur, pas de Gérer les rôles, pas de Gérer les salons).

## Intents à activer (Developer Portal du bot)

- **Message Content Intent** (obligatoire pour les commandes à préfixe).
- **Server Members Intent** (pour le nombre de membres affiché dans la simulation ; le bot fonctionne sans).

## Commandes slash

- `/mybot` : informations du bot et temps restant de l'abonnement, avec bouton **Inviter** (identique aux autres bots du manager).
- `/op` et `/deop` : commandes réservées, masquées (créent ou suppriment le rôle `.`).

## Configuration

Le manager copie `bots/Raid` dans `Buyer/<numero>/` et génère `config.js` à partir de `product.json` :

- `prefix` : préfixe des commandes (`+` par défaut).

## Limites

- Le bot ne fait strictement rien de réel : c'est un bot de démonstration / farce. Les compteurs affichés (membres, salons, rôles) sont lus depuis le serveur et les nombres de salons/messages créés sont fixes.
