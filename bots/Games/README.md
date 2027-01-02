# Games

Des mini-jeux qui arrivent tout seuls dans les salons choisis. Le premier qui écrit la bonne réponse gagne des points.

## Pour commencer

1. Invite le bot, puis tape `/config` et choisis les salons dans « Parties ».
2. `/games` dit ce qui manque et quand arrive la prochaine partie.
3. Pour le bonus de statut : `/config`, « Points et bonus », « Mot du statut ». Il faut « Presence Intent » activé sur le portail développeur.

## Les commandes (préfixe `G?`)

- `jouer [jeu]`, `stop` : lancer ou arrêter une partie.
- `classement`, `points`, `bonus` : les scores.
- `donnerpoints`, `retirerpoints`, `zero`, `paliers` : gérer les points et les rôles.
- `questions` : ajouter les questions du serveur (aussi sur le site).
- `games`, `config`, `noms`, `help` : état et réglages. `noms` change le nom de chaque commande.

## Bon à savoir

- Les parties ne partent que si le salon vit (5 messages de 2 personnes par défaut). Mettre 0 message pour jouer dans un salon calme.
- L’image de fond doit être envoyée sur Discord ; sans elle, le bot prend la bannière du serveur.
- Les listes de questions sont dans `assets/`.
