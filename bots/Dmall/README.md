# Bot Dmall (NexStudio)

Bot Discord **public** qui envoie un message prive a **tous les membres** d'un serveur (hors bots), sauf ceux qui ont refuse avec `.dm off`. Chaque membre ajoute **ses propres tokens** de bots emetteurs dans son panel : seuls ses bots envoient les MP. Le bot Dmall lui-meme n'envoie aucun MP, il affiche seulement le panel. Interface en containers Discord (Components V2) gris et discrets, dans le style du bot Gestion.

## Commandes (préfixe `.` par défaut)

- `.dmall` ou mentionner le bot seul (`@Bot`) : ouvre le panel d'envoi (permission **Gérer le serveur** ou propriétaire du bot).
- `.dm off` : refuse les messages prives (fonctionne aussi en message prive avec le bot).
- `.dm on` : accepte de nouveau les messages prives.
- `.dm` : affiche ton statut.
- `/mybot` : informations du bot et temps restant de l'abonnement (seule commande slash, identique aux autres bots).

## Le panel `.dmall`

Panel gris, compact, en sections :

- **Serveur** : nom du serveur choisi et **nombre total de membres** (`X membres au total · Y bots émetteurs`).
- **Message** : aperçu du texte prive et compteur de caractères (`0 / 2000 caractères`).
- **Réglages** : vitesse d'envoi, bots émetteurs du membre (en ligne, sur le serveur, hors ligne), nombre d'exclus `.dm off`.
- **Progression** : barre de progression, pourcentage, envois / total, envoyés, échoués, MP fermés, exclus.

Boutons et menus :

- **Modifier le texte** : formulaire pour ecrire le message prive (2000 caracteres maximum).
- **Bots émetteurs** : chaque membre ajoute **ses propres tokens** (un token par ligne, vide = aucun). Les tokens sont enregistres pour ce membre dans `data/senders.json`. Ses panels utilisent uniquement ses bots. Sans bot emetteur, aucun envoi n'est possible.
- **Vitesse d'envoi des MP** : menu deroulant.
  - **Automatique (limite Discord)** par defaut : les MP partent a la vitesse autorisee par Discord ; le bot attend automatiquement quand Discord demande une pause (limite de debit / erreur 429) et reessaie jusqu'a 4 fois.
  - Ou un delai fixe : 0,1 seconde (100 ms), 0,5 seconde (500 ms), 1, 2, 3, 5, 10, 20, 30 ou 60 secondes. Le delai minimum est 100 ms (0,1 seconde) : Discord ne permet pas d'aller plus vite que sa limite.
- **Choisir un serveur** : menu deroulant avec les serveurs des bots du membre ou il peut gerer les messages (les 25 plus gros), avec le nombre de membres et le nombre de bots emetteurs presents.
- **Lancer** : repartit le texte en message prive entre les bots emetteurs du membre presents sur le serveur choisi (chacun son tour), pour **tous les membres humains du serveur**, sauf les membres qui ont fait `.dm off`.
- **Arrêter** : arrete l'envoi en cours.

Si un bot emetteur est bloque ou retire pendant l'envoi, ses messages comptent comme echoues : aucun autre bot ne prend le relais automatiquement. Seule la personne qui a ouvert le panel peut utiliser ses boutons.

## Permissions et intents

- **Ouvrir le panel** : permission **Gérer le serveur** (ou Administrateur) ou propriétaire du bot (`ownerId`).
- **Ajouter ses bots emetteurs** : chaque membre le fait lui-meme dans son panel (tokens propres au membre).
- **Bot Dmall** : permission **Envoyer des messages** dans le salon du panel.
- **Developer Portal du bot Dmall** : activer **Message Content Intent** et **Server Members Intent**.
- **Bots emetteurs** : ils doivent etre sur le serveur a cibler et avoir l'intent **Server Members Intent** active (sinon la liste des membres est incomplete et le panel l'indique). Utilise de preference tes propres bots.

## Données

- `data/dmoptout.json` : liste des membres qui ont refuse les MP (`.dm off`). Conserve lors des mises a jour du bot.
- `data/senders.json` : tokens des bots emetteurs, ranges par membre (`{ "users": { "<id membre>": ["token", ...] } }`). Conserve lors des mises a jour du bot. Ne partage jamais ce fichier.
- Ancien format `{ "tokens": [...] }` : repris automatiquement pour le proprietaire du bot (`ownerId`).

## Limites

- Un membre qui a ses MP fermes (option Discord) apparait dans les echecs (« MP fermes »).
- Les bots ne recoivent pas de message prive.
- Les membres qui font `.dm off` sont exclus immediatement, meme pendant un envoi en cours.
- Le panel est garde en memoire : apres un redemarrage du bot, il faut relancer `.dmall` pour en ouvrir un nouveau (les exclusions `.dm off` et les bots emetteurs restent enregistres).
