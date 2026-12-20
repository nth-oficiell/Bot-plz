# Bot Everyone (NexStudio)

Bot Discord **public** avec une seule commande : `.everyone`. Le bot supprime le message puis mentionne tous les membres du serveur (hors bots) en texte simple, sans embed. Les messages de mentions envoyes par le bot sont aussi supprimes automatiquement apres 2 secondes.

## Commande (préfixe `.` par défaut)

- `.everyone` : supprime le message de commande, puis envoie les mentions de tous les membres (hors bots). Les mentions sont réparties dans le moins de messages possible : chaque message contient jusqu'à 2000 caractères de mentions (`<@id>`), donc environ 90 membres par message. Chaque message de mentions est supprime automatiquement 2 secondes apres son envoi (le temps que la notification arrive). Aucun embed, aucun bouton.

La commande ne réagit qu'au message exact `.everyone` (le préfixe se règle dans `Buyer/<numero>/config.js` avec `prefix`). Les autres messages sont ignorés.

## Permissions

- **Utilisateur** : la commande est réservée aux membres qui ont la permission **Mentionner @everyone** (ou Administrateur), comme la règle Discord pour `@everyone`. Sinon le message est supprimé et un court message « Permission requise : Mentionner @everyone. » est envoyé puis supprimé après 4 secondes.
- **Bot** : permission **Gérer les messages** pour supprimer le message de commande et les messages de mentions, et **Voir les salons**, **Envoyer des messages**, **Mentionner @everyone** dans le salon. Le rôle du bot doit être au-dessus des rôles à mentionner si le salon a des restrictions.

## Intents à activer (Developer Portal du bot)

- **Message Content Intent** (obligatoire pour la commande à préfixe).
- **Server Members Intent** (obligatoire pour récupérer la liste complète des membres à mentionner).

## Commandes slash

Seule commande slash : `/mybot` (informations du bot et temps restant de l'abonnement, avec bouton **Inviter**), identique aux autres bots du manager.

## Configuration

Le manager copie `bots/Everyone` dans `Buyer/<numero>/` et génère `config.js` à partir de `product.json` :

- `prefix` : préfixe de la commande (`.` par défaut).

## Limites

- Les bots ne sont pas mentionnés.
- Sur un très gros serveur, plusieurs messages sont envoyés (un toutes les 2000 caractères de mentions).
- Si le bot n'a pas la permission **Gérer les messages**, le message `.everyone` reste dans le salon.
