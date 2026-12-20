# Bot Dmall (NexStudio)

Bot Discord **public** qui envoie un message prive aux membres d'un serveur (hors bots), sauf ceux qui ont refuse avec `.dm off`. Interface en containers Discord (Components V2) gris et discrets, dans le style du bot Gestion.

## Commandes (préfixe `.` par défaut)

- `.dmall` ou mentionner le bot seul (`@Bot`) : ouvre le panel d'envoi (permission **Gérer le serveur** ou propriétaire du bot).
- `.dm off` : refuse les messages prives de ce bot (fonctionne aussi en message prive avec le bot).
- `.dm on` : accepte de nouveau les messages prives.
- `.dm` : affiche ton statut.
- `/mybot` : informations du bot et temps restant de l'abonnement (seule commande slash, identique aux autres bots).

## Le panel `.dmall`

- **Modifier le texte** : bouton qui ouvre un formulaire pour ecrire le message prive (2000 caracteres maximum).
- **Choisir le serveur** : menu deroulant avec la liste des serveurs du bot et leur nombre de membres (les 25 plus gros serveurs).
- **Lancer l'envoi** : envoie le texte en message prive a tous les membres du serveur choisi, sauf les bots et les membres qui ont fait `.dm off`.
- **Arrêter** : arrete l'envoi en cours.
- Le panel affiche en direct l'avancement : envoyes, echoues (dont MP fermes), exclus.

L'envoi se fait avec le seul token du bot, a raison d'un message prive toutes les 2 secondes environ (pas de mode rapide, pas de changement de token, pas de rotation apres un ban). Seule la personne qui a ouvert le panel peut utiliser ses boutons.

## Permissions et intents

- **Ouvrir le panel** : permission **Gérer le serveur** (ou Administrateur) ou propriétaire du bot (`ownerId`).
- **Bot** : permission **Envoyer des messages** dans le salon du panel.
- **Developer Portal du bot** : activer **Message Content Intent** et **Server Members Intent**.

## Données

- `data/dmoptout.json` : liste des membres qui ont refuse les MP (`.dm off`). Conserve lors des mises a jour du bot.

## Limites

- Un membre qui a ses MP fermes (option Discord) apparait dans les echecs (« MP fermes »).
- Les bots ne recoivent pas de message prive.
- Les membres qui font `.dm off` sont exclus immediatement, meme pendant un envoi en cours.
- Le panel est garde en memoire : apres un redemarrage du bot, il faut relancer `.dmall` pour en ouvrir un nouveau (les exclusions `.dm off` restent enregistrees).
