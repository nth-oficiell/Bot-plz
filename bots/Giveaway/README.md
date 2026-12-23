# Giveaway (produit du manager)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Server Members Intent et Message Content Intent.
Commandes : /giveaway (panneau), /list, /end, /reroll, /pause, /unpause, /help, /onepage, /ping, /support (et les mêmes avec le préfixe, "!" par défaut).
Le préfixe se change dans Buyer/<numero>/config.js (prefix). Le propriétaire du bot est automatiquement propriétaire du bot pour les permissions.

## Panneau `+giveaway` / `/giveaway`

- Salon, prix, titre, description, réaction (ou emoji du bouton), mode de participation (`reaction` ou `bouton`), durée, nombre de gagnants, rôle requis, âge minimum du compte (en jours), boosters uniquement, lanceur, gagnant imposé.
- Mode `reaction` : les membres participent en réagissant avec l'emoji du giveaway.
- Mode `bouton` : un bouton « Participer » est ajouté au message ; un clic ajoute la participation, un second clic la retire. Les conditions (rôle requis, âge minimum du compte, boosters uniquement) sont vérifiées à chaque clic et au moment du tirage.
- Les réglages du panneau sont mémorisés par serveur dans `Buyer/<numero>/data/panel.json` et rechargés après un redémarrage.
- Les giveaways (en cours et terminés récemment) sont sauvegardés dans `Buyer/<numero>/data/giveaways.json` (conservés lors d'une mise à jour). Les anciens giveaways au format discord-giveaways encore en cours sont convertis automatiquement au démarrage.
- Le bot a besoin de la permission « Ajouter des réactions » dans le salon pour le mode réaction, et de « Voir le salon » / « Envoyer des messages » / « Joindre des fichiers » pour les messages Components V2.

## Lancement rapide

`!gstart <durée> <gagnants> <prix>` lance un giveaway dans le salon en une ligne (ex. `!gstart 1h 1 Nitro`). L'emoji, le mode de participation, le titre et le rôle requis reprennent les réglages du panneau `!giveaway`.
Les commandes `end`, `reroll`, `pause` et `unpause` ne trouvent que les giveaways du serveur où elles sont tapées.
