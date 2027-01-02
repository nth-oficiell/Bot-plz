# Giveaway (produit du manager)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Server Members Intent et Message Content Intent.
Commandes : /giveaway (panneau), /list, /end, /reroll, /pause, /unpause, /help, /onepage, /ping (et les mêmes avec le préfixe, "!" par défaut).
Le préfixe se change dans Buyer/<numero>/config.js (prefix). Le propriétaire du bot est automatiquement propriétaire du bot pour les permissions.

## Panneau `+giveaway` / `/giveaway`

- Création : salon, lot, phrase, description, image du lot, durée, nombre de gagnants, participation (`bouton` ou `réaction`), emoji, organisateur affiché, message privé aux gagnants, délai pour réclamer, rôle mentionné au lancement, gagnant imposé.
- Conditions facultatives, affichées dans le message : rôle demandé, rôles exclus, âge du compte, ancienneté sur le serveur, boosters, être en vocal au tirage ; chances en plus par rôle.
- « Gérer les giveaways en cours » : modifier le lot, le nombre de gagnants, la description, l’image, prolonger ou raccourcir, mettre en pause, terminer.
- Sur le message : « Participer » (un second clic retire) et « Participants » (liste par pages). À la fin : « Refaire le tirage » pour l’organisateur et le staff ; les anciens gagnants ne sont pas retirés au sort.
- Le brouillon est enregistré par serveur dans `data/panel.json`, les giveaways dans `data/giveaways.json` (conservés lors d’une mise à jour, y compris l’ancien format discord-giveaways).
- `src/gwcore.js` et `src/gwpanel.js` sont identiques dans Giveaway, Gestion, Gestion publique et Gestion V4 : un changement se recopie.
- Le bot a besoin de « Ajouter des réactions » pour le mode réaction, et de « Voir le salon » / « Envoyer des messages ».

## Lancement rapide

`!gstart <durée> <gagnants> <prix>` lance un giveaway dans le salon en une ligne (ex. `!gstart 1h 1 Nitro`). L'emoji, le mode de participation, le titre et le rôle requis reprennent les réglages du panneau `!giveaway`.
Les commandes `end`, `reroll`, `pause` et `unpause` ne trouvent que les giveaways du serveur où elles sont tapées.
