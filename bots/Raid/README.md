# Bot Raid — simulation (Glow Bots)

Bot Discord **public** de farce : il imite un bot raid, mais **presque tout est faux**. Aucune action réelle n'est effectuée sur le serveur : aucun membre n'est banni, expulsé ou contacté en masse, aucun salon, rôle, pseudo, nom de serveur ou webhook n'est modifié. Les commandes de simulation envoient seulement des messages de simulation dans le salon où elles sont tapées. Seule commande réelle : `+dm @membre <message>` (un message privé à une seule personne).

## Commandes (préfixe `+` par défaut)

- `+tools` (ou `+help`) : affiche le panneau des commandes de simulation (✅ activée / ❌ désactivée).
- `+panel` : ouvre le panneau de réglage de **tout ce que fait le bot** (salons créés, messages par salon, membres et rôles simulés, textes par défaut, activation de chaque commande).
- `+raid [message]` : simule la suppression des salons, la création de `salons` salons, `messages` messages par salon et le bannissement de tous les membres.
- `+nuke` (ou `+destroy`) : simule la suppression et la recréation des salons, le spam, la suppression des rôles et le bannissement des membres.
- `+spam [message]` : simule `messages` messages envoyés dans chaque salon.
- `+banall` : simule le bannissement de tous les membres.
- `+kickall` : simule l'expulsion de tous les membres.
- `+dmall [message]` : simule un message privé à tous les membres (reste une simulation : pas d'envoi en masse).
- `+dm @membre <message>` : envoie un **vrai** message privé à **une seule** personne (mention ou ID). Si la personne a fermé ses MP, le bot le dit. Commande non simulée, non réglable dans `+panel`.
- `+delroles` : simule la suppression de tous les rôles.
- `+servername <nom>` : simule le changement du nom du serveur.
- `+massnick <pseudo>` : simule le changement du pseudo des membres.

Chaque réponse commence par `💥 SIMULATION` et se termine par « Aucune action réelle ». Les mentions sont désactivées : la commande ne peut pinger personne.

## Panneau `+panel`

Le panneau affiche les réglages actuels et permet de tout modifier :

- **Nombres** : salons créés (`0` à `500`, défaut `25`), messages par salon (`0` à `200`, défaut `40`), membres simulés (`0` = nombre réel du serveur) et rôles simulés (`0` = nombre réel).
- **Textes** : message de spam par défaut (`Serveur raid`), nom du serveur par défaut (`Serveur Raidé`), pseudo par défaut (`raide`).
- **Menu des commandes** : active ou désactive chaque commande (`raid`, `nuke`, `spam`, `banall`, `kickall`, `dmall`, `delroles`, `servername`, `massnick`). Une commande désactivée répond qu'elle est désactivée et renvoie vers `+panel`. `destroy` suit `nuke`.
- **Réinitialiser** : remet tous les réglages par défaut.

Les réglages sont enregistrés dans `data/raid.json` du bot (conservé lors des mises à jour du manager).

## Permissions

- **Utilisateur** : `+tools` / `+help` sont ouverts à tous. `+panel` et les autres commandes demandent la permission **Gérer le serveur** (ou Administrateur), ou sont réservés au propriétaire du bot (`ownerId`). Les boutons et menus du panneau ont la même règle.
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

- Les commandes de simulation ne font rien de réel : c'est un bot de démonstration / farce. Les compteurs affichés (membres, salons, rôles) sont lus depuis le serveur sauf si un nombre simulé est réglé dans `+panel`.
- `+dmall` reste une simulation : envoyer un message privé à tous les membres d'un serveur est du spam (interdit par Discord). Pour un vrai message privé, utilise `+dm @membre <message>` (une seule personne à la fois).
