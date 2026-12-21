# Bot Dmall (NexStudio)

Bot Discord **public** qui envoie un message prive a **tous les membres** d'un serveur (hors bots), sauf ceux qui ont refuse avec `.dm off`. Chaque membre ajoute **ses propres tokens** de bots emetteurs dans son panel : seuls ses bots envoient les MP. Le bot Dmall lui-meme n'envoie aucun MP, il affiche seulement le panel. Interface en containers Discord (Components V2) gris et discrets, dans le style du bot Gestion.

## Commandes (préfixe `.` par défaut)

- `.dmall` ou mentionner le bot seul (`@Bot`) : ouvre le panel d'envoi (permission **Gérer le serveur** ou propriétaire du bot).
- `.dm off` : refuse les messages prives (fonctionne aussi en message prive avec le bot).
- `.dm on` : accepte de nouveau les messages prives.
- `.dm` : affiche ton statut.
- `/mybot` : informations du bot et temps restant de l'abonnement (seule commande slash, identique aux autres bots).

## Le panel `.dmall`

Panel gris compact, guidé **étape par étape**. Tout en haut, une ligne indique ce qu'il faut faire maintenant : `Étape 1 sur 4 · Ajoute tes bots émetteurs`, puis `Étape 2 sur 4 · Choisis un ou plusieurs serveurs`, `Étape 3 sur 4 · Écris ton message`, `Étape 4 sur 4 · Lance l'envoi`. En dessous, 4 sections numérotées dans l'ordre, chacune avec son statut (`À FAIRE`, `OK`, `PRÊT`, `EN COURS`, `TERMINÉ`, `ARRÊTÉ`, ...). En haut, le nom du membre qui l'a ouvert (`Panel de <prénom>`). Si le serveur principal a une bannière, elle s'affiche en grand dans l'en-tête ; sinon l'icône du serveur (ou l'avatar du bot Dmall) s'affiche à droite. Le nombre de membres exclus des MP (`.dm off`) est affiché en bas du panel.

- **01 · Bots émetteurs** (avatar d'un bot émetteur à droite) : nombre de bots du membre en ligne, disponibles sur les serveurs choisis, hors ligne / désactivés. Deux menus : **Coche un ou plusieurs bots** (liste des bots émetteurs du membre avec leur point de statut `●` en ligne, `◐` connexion, `○` hors ligne, `◌` désactivé ; coché si actif ; seuls les bots cochés envoient les MP ; décocher ne supprime pas le token ; un bot ajouté est coché par défaut) et **Gérer mes bots émetteurs** (ou **Ajouter mes bots émetteurs** sans bot) qui ouvre un formulaire pour ajouter ou retirer **ses propres tokens** (un token par ligne, vide = aucun). Les tokens sont enregistrés pour ce membre dans `data/senders.json`. Un token déjà enregistré par un autre membre est refusé (un bot émetteur appartient à un seul membre). Sans bot émetteur, aucun envoi n'est possible ; le menu **Coche un ou plusieurs bots** n'est alors pas affiché.
- **02 · Serveurs** (icône du serveur principal dans le bloc quand la bannière occupe l'en-tête) : un seul serveur choisi affiche son nom, son **nombre total de membres** et le nombre de bots émetteurs sur ce serveur. Plusieurs serveurs choisis affichent le nombre de serveurs, le total de membres et le nom des serveurs. Le menu **Choisir un ou plusieurs serveurs** est juste en dessous (sélection multiple avec cases cochées ; serveurs des bots du membre où il peut gérer les messages, les 25 plus gros, avec le nombre de membres et de bots émetteurs).
- **03 · Message** : aperçu du texte privé dans un bloc de code, sur 2 lignes maximum (avec `…` si le texte est plus long) et compteur de caractères (`0 / 2000 caractères`). Le menu sous le bloc (Écrire le message / Modifier le message) ouvre le formulaire du message (2000 caractères maximum).
- **04 · Envoi** : vitesse d'envoi (menu **Choisir une vitesse**), puis progression : ce que le bot est en train de faire (`Préparation · récupération des membres du serveur...` ou `des serveurs...`, `Envoi des MP en cours`, `Terminé`, `Arrêté`), barre de progression, pourcentage, envois / total, temps restant estimé et vitesse réelle (`~4 min 20 s restantes · 2,3 MP/s`), envoyés, échoués, MP fermés, exclus. Le panel se met à jour tout seul pendant l'envoi (environ toutes les 0,7 seconde) sans ralentir les MP. Puis le menu **Lancer ou arrêter l'envoi**.
  - **Automatique (limite Discord)** par défaut, le plus rapide : plusieurs MP partent en même temps (jusqu'à 6 en parallèle) à la vitesse autorisée par Discord ; le bot attend automatiquement quand Discord demande une pause (limite de débit / erreur 429) et réessaie jusqu'à 4 fois.
  - Ou un délai fixe : 0,1 seconde (100 ms), 0,5 seconde (500 ms), 1, 2, 3, 5, 10, 20, 30 ou 60 secondes. Dans ce mode, les MP partent un par un avec ce délai entre chaque. Le délai minimum est 100 ms (0,1 seconde) : Discord ne permet pas d'aller plus vite que sa limite.
- **Tes stats** : sous la progression, totaux cumulés du membre sur tous ses envois (envois, envoyés, échoués, arrêtés) dans un bloc de code en colonnes alignées, puis les **3 derniers envois** (date, serveur, résultat). Conservés dans `data/stats.json`.

Tous les contrôles sont des menus déroulants (aucun bouton), placés dans les sections 01 à 04 :

- **Lancer l'envoi** (menu **Lancer ou arrêter l'envoi**, sous la progression) : répartit le texte en message privé entre les bots émetteurs actifs du membre présents sur les serveurs choisis (chacun son tour), pour **tous les membres humains des serveurs choisis**, sauf les membres qui ont fait `.dm off`. Un membre présent dans plusieurs serveurs choisis ne reçoit qu'un seul MP.
- **Arrêter l'envoi** (même menu) : arrête l'envoi en cours.
- **Ton propre panel** : chaque membre lance `.dmall` pour ouvrir le sien. Si quelqu'un clique sur le panel d'un autre membre, le bot lui répond en message visible par lui seul : « Ce panneau appartient à un autre membre. Utilisez `/buybot` ou `/mybots` pour ouvrir le vôtre. »

Si un bot emetteur est bloque ou retire pendant l'envoi, ses messages comptent comme echoues : aucun autre bot ne prend le relais automatiquement. Seule la personne qui a ouvert le panel peut utiliser ses menus, et elle seule voit et utilise ses propres bots émetteurs.

## Réglages mémorisés

Pour chaque membre, le bot retient le dernier **texte**, les derniers **serveurs** et la dernière **vitesse** (`data/prefs.json`) et les recharge à la prochaine ouverture du panel avec `.dmall`. Un serveur mémorisé n'est réutilisé que s'il est encore disponible avec les bots actifs du membre.

## Permissions et intents

- **Ouvrir le panel** : permission **Gérer le serveur** (ou Administrateur) ou propriétaire du bot (`ownerId`).
- **Ajouter ses bots emetteurs** : chaque membre lance `.dmall` et ajoute lui-même ses tokens dans son propre panel (chaque membre a ses bots, séparés de ceux des autres).
- **Bot Dmall** : permission **Envoyer des messages** dans le salon du panel.
- **Developer Portal du bot Dmall** : activer **Message Content Intent** et **Server Members Intent**.
- **Bots emetteurs** : ils doivent etre sur le serveur a cibler et avoir l'intent **Server Members Intent** active (sinon la liste des membres est incomplete et le panel l'indique). Utilise de preference tes propres bots.

## Données

- `data/dmoptout.json` : liste des membres qui ont refuse les MP (`.dm off`). Conserve lors des mises a jour du bot.
- `data/senders.json` : tokens des bots emetteurs, ranges par membre (`{ "users": { "<id membre>": ["token", ...] }, "off": { "<id membre>": ["token desactive", ...] } }`). `off` liste les bots decoches dans le menu (absents = tous actifs). Conserve lors des mises a jour du bot. Ne partage jamais ce fichier.
- `data/stats.json` : statistiques cumulees par membre et derniers envois (10 gardes, 3 affiches). Conserve lors des mises a jour.
- `data/prefs.json` : dernier texte, derniers serveurs (`serverIds`) et derniere vitesse de chaque membre. Conserve lors des mises a jour.
- Ancien format `{ "tokens": [...] }` : repris automatiquement pour le proprietaire du bot (`ownerId`).

## Limites

- Un membre qui a ses MP fermes (option Discord) apparait dans les echecs (« MP fermes »).
- Les bots ne recoivent pas de message prive.
- Les membres qui font `.dm off` sont exclus immediatement, meme pendant un envoi en cours.
- Le panel est garde en memoire : apres un redemarrage du bot, il faut relancer `.dmall` pour en ouvrir un nouveau (les exclusions `.dm off` et les bots emetteurs restent enregistres).
