# Games

Des mini-jeux qui arrivent tout seuls dans les salons choisis. Le premier qui écrit la bonne réponse gagne des points.

## Pour commencer

1. Invite le bot avec « Gérer les salons » et « Gérer les rôles », puis tape `/setupall` : il montre son plan, puis crée le salon, le podium et les rôles à gagner. Tout s’annule pendant une heure.
2. `/auto 30m` lance une partie toutes les 30 minutes. `/auto` tout court ouvre le panneau : rythme, condition, salons, pause.
3. Pour le bonus de statut : `/config`, « Réponses et points », « Mot du statut ». Il faut « Presence Intent » activé sur le portail développeur.

## Les commandes (préfixe `G?`)

- `jouer [jeu]`, `stop` : lancer ou arrêter une partie.
- `classement`, `points`, `bonus` : les scores.
- `donnerpoints`, `retirerpoints`, `zero`, `paliers` : gérer les points et les rôles.
- `setupall`, `auto [rythme]` : tout installer, et le temps entre deux parties.
- `questions` : ajouter les questions du serveur (aussi sur le site).
- `games`, `config`, `noms`, `help` : état et réglages. `noms` change le nom de chaque commande.

## Bon à savoir

- Avec un rythme choisi dans `/auto`, la partie part à l’heure même si personne ne parle. Après 3 parties sans un seul message, le bot attend que quelqu’un écrive (réglable). Sans rythme choisi : au hasard entre 5 et 10 minutes, et seulement si le salon discute.
- Le temps se compte depuis le début de la dernière partie, et continue après un redémarrage.
- L’image de fond doit être envoyée sur Discord ; sans elle, le bot prend la bannière du serveur.
- Les listes de questions sont dans `assets/`.
