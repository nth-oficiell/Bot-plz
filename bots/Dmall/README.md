# Bot Dmall (NexStudio)

Bot Discord **public** qui envoie un message prive a **tous les membres** d'un serveur (hors bots), sauf ceux qui ont refuse avec `.dm off`. Chaque membre ajoute **ses propres tokens** de bots emetteurs dans son panel : seuls ses bots envoient les MP. Le bot Dmall lui-meme n'envoie aucun MP, il affiche seulement le panel. Interface en containers Discord (Components V2) gris et discrets, dans le style du bot Gestion.

## Commandes (préfixe `.` par défaut)

- `.dmall` ou mentionner le bot seul (`@Bot`) : ouvre le panel d'envoi (aucune permission requise : chaque membre du serveur peut ouvrir le sien).
- `.dm off` : refuse les messages prives (fonctionne aussi en message prive avec le bot).
- `.dm on` : accepte de nouveau les messages prives.
- `.dm` : affiche ton statut.
- `/mybot` : informations du bot et temps restant de l'abonnement (seule commande slash, identique aux autres bots).

## Le panel `.dmall`

Panel gris compact, **vraiment étape par étape** : le panel n'affiche **qu'une seule étape à la fois**, avec **un seul sélecteur d'action** par étape (plus le menu des étapes tout en bas). En haut, une ligne indique l'étape en cours : `Étape 1 sur 5 · Ajoute tes bots émetteurs`, `Étape 2 sur 5 · Choisis un ou plusieurs serveurs`, `Étape 3 sur 5 · Écris ton message`, `Étape 5 sur 5 · Lance l'envoi`, avec une aide en dessous et le statut de l'étape (`À FAIRE`, `OK`, `PRÊT`, `EN COURS`, `TERMINÉ`, `ARRÊTÉ`, ...). Dès qu'une étape est remplie, le panel passe **tout seul** à la suivante : bots prêts → serveurs → message → envoi. La vitesse est automatique par défaut (comme avant) ; l'étape `Étape 4 · Vitesse` reste accessible à tout moment par le menu **Changer d'étape** pour choisir un délai fixe. Le menu **Changer d'étape** en bas permet aussi de revenir sur une étape (il est désactivé pendant un envoi). Rien n'est pré-rempli avec les choix précédents : chaque ouverture repart de zéro. En haut, le nom du membre qui l'a ouvert (`Panel de <prénom>`). Si le serveur principal a une bannière, elle s'affiche en grand dans l'en-tête ; sinon l'icône du serveur (ou l'avatar du bot Dmall) s'affiche à droite. Le nombre de membres exclus des MP (`.dm off`) est affiché en bas du panel.

- **Étape 1 · Bots émetteurs** (avatar d'un bot émetteur à droite) : nombre de bots du membre en ligne, disponibles sur les serveurs choisis, hors ligne / désactivés. **Un seul menu** : **Coche un ou plusieurs bots** (les 24 premiers bots émetteurs du membre avec leur point de statut `●` en ligne, `◐` connexion, `○` hors ligne, `◌` désactivé ; coché si actif ; seuls les bots cochés envoient les MP ; décocher ne supprime pas le token ; un bot ajouté est coché par défaut), avec en dernière option **Gérer mes bots (tokens)** qui ouvre un formulaire pour ajouter ou retirer **ses propres tokens** : coller les tokens (un par ligne, vide = aucun) **ou importer jusqu'à 5 fichiers `.txt`** (un ou plusieurs tokens par ligne, 10 Mo max par fichier, **autant de tokens que tu veux par fichier**, sans limite par import). Les tokens importés sont ajoutés à la liste du formulaire. Sans aucun bot, le menu devient **Ajouter mes bots émetteurs** et ouvre directement ce formulaire. Les tokens sont enregistrés pour ce membre dans `data/senders.json`. Un token déjà enregistré par un autre membre est refusé (un bot émetteur appartient à un seul membre). Les bots se connectent **progressivement, 3 à la fois maximum, en arrière-plan** : importer beaucoup de tokens ne bloque plus le panel, qui reste réactif et se met à jour tout seul dès que des bots passent en ligne (ou échouent). Chaque connexion a un délai maximum de **15 secondes** (REST + WebSocket + prêt) : si un bot ne répond pas, il est détruit et marqué hors ligne au lieu de tourner en boucle. Un bot déjà en ligne qui perd la connexion a **15 secondes** pour se reconnecter ; sinon il est détruit et marqué hors ligne (relance l'import ou enregistre à nouveau tes tokens pour retenter). Si Discord est injoignable (3 échecs réseau d'affilée), les bots encore en attente passent aussi hors ligne. Délais modifiables avec les variables d'environnement `DMALL_CONNECT_TIMEOUT_MS` et `DMALL_RECONNECT_TIMEOUT_MS` (en millisecondes).
- **Étape 2 · Serveurs** (icône du serveur principal dans le bloc quand la bannière occupe l'en-tête) : **un seul menu**, **Choisir un ou plusieurs serveurs** (sélection multiple avec cases cochées ; tous les serveurs où les bots émetteurs du membre sont présents, les 25 plus gros, avec le nombre de membres et de bots émetteurs). Un seul serveur choisi affiche son nom, son **nombre total de membres** et le nombre de bots émetteurs sur ce serveur. Plusieurs serveurs choisis affichent le nombre de serveurs, le total de membres et le nom des serveurs.
- **Étape 3 · Message** : aperçu du texte privé dans un bloc de code, sur 2 lignes maximum (avec `…` si le texte est plus long) et compteur de caractères (`0 / 2000 caractères`). **Un seul menu** (Écrire le message / Modifier le message) ouvre le formulaire du message (2000 caractères maximum). Écris `{user}` dans le message pour mentionner le membre qui reçoit le MP (remplacé par `<@id>` à l'envoi, seul ce membre est mentionnable).
- **Étape 4 · Vitesse (facultative)** : **un seul menu**, **Choisir une vitesse**. Par défaut, la vitesse est **Automatique (rapide · 50 MP/s par bot)** ; cette étape n'est pas imposée après le message. Le menu des étapes permet d'y aller pour choisir un délai fixe ; le panel revient ensuite tout seul à l'étape 5. La vitesse n'est pas mémorisée d'une ouverture à l'autre.
  - **Automatique (rapide · 50 MP/s par bot)** par défaut : chaque bot émetteur envoie à environ **50 MP/s** en même temps que les autres (jusqu'à **500 MP/s** au total, 40 envois en parallèle par bot). Les membres sont répartis équitablement entre les bots émetteurs disponibles. Les salons MP sont mis en cache pour éviter une requête à chaque envoi. Le bot attend automatiquement quand Discord demande une pause (limite de débit / erreur 429) et réessaie jusqu'à 6 fois. La vitesse réelle dépend des limites Discord et du nombre de bots émetteurs.
  - Ou un délai fixe : 0,1 seconde (100 ms), 0,5 seconde (500 ms), 1, 2, 3, 5, 10, 20, 30 ou 60 secondes. Dans ce mode, les MP partent un par un avec ce délai entre chaque. Le délai minimum est 100 ms (0,1 seconde) : Discord ne permet pas d'aller plus vite que sa limite.
- **Étape 5 · Envoi** : la vitesse choisie, l'état de l'option **Nouveaux membres seulement**, le nombre de membres déjà contactés enregistrés, la progression (ce que le bot est en train de faire : `Préparation · récupération des membres du serveur...` ou `des serveurs...`, `Envoi des MP en cours`, `Terminé`, `Arrêté`), barre de progression, pourcentage, envois / total, temps restant estimé et vitesse réelle (`~4 min 20 s restantes · 2,3 MP/s`), envoyés, échoués, MP fermés, exclus, puis **un seul menu**, **Lancer ou arrêter l'envoi** (avec aussi l'option pour activer ou désactiver **Nouveaux membres seulement**). Le panel se met à jour tout seul pendant l'envoi (environ toutes les 0,7 seconde) sans ralentir les MP.
- **Tes stats** : sous la progression, totaux cumulés du membre sur tous ses envois (envois, envoyés, échoués, arrêtés) dans un bloc de code en colonnes alignées, puis les **3 derniers envois** (date, serveur, résultat). Conservés dans `data/stats.json`.

Tous les contrôles sont des menus déroulants (aucun bouton). Chaque étape n'a qu'un seul sélecteur d'action, plus le menu des étapes en bas :

- **Lancer l'envoi** (menu **Lancer ou arrêter l'envoi**, sous la progression) : répartit le texte en message privé entre les bots émetteurs actifs du membre présents sur les serveurs choisis (chacun son tour), pour **tous les membres humains des serveurs choisis**, sauf les membres qui ont fait `.dm off`. Un membre présent dans plusieurs serveurs choisis ne reçoit qu'un seul MP. Au lancement, chaque serveur choisi est vérifié **une seule fois** (les membres sont récupérés avec le premier bot émetteur disponible du serveur) et jusqu'à **8 serveurs en parallèle** ; les autres bots émetteurs du serveur servent ensuite à l'envoi sans refaire la récupération des membres. Chaque tentative a un délai max de **20 secondes** (variable `DMALL_FETCH_TIMEOUT_MS`) : si un bot ne répond pas, Dmall essaie tout de suite le bot émetteur suivant du serveur. Si un bot émetteur échoue (bloqué, retiré, etc.), le MP est **retenté automatiquement avec un autre bot émetteur du membre** présent sur le serveur ; s'il n'y en a pas ou que tous échouent, il compte comme échoué.
- **Nouveaux membres seulement** (option dans le menu **Lancer ou arrêter l'envoi**) : quand elle est activée, les membres déjà contactés avec succès lors d'un envoi précédent sont ignorés (comptés dans les exclus). Les membres contactés avec succès sont enregistrés par membre dans `data/contacted.json`, même si l'option est désactivée pendant cet envoi.
- **Arrêter l'envoi** (même menu) : arrête l'envoi en cours.
- **Ton propre panel** : chaque membre lance `.dmall` pour ouvrir le sien. Si quelqu'un clique sur le panel d'un autre membre, le bot lui répond en message visible par lui seul : « Ce panneau appartient à un autre membre. Utilisez `/buybot` ou `/mybots` pour ouvrir le vôtre. »

Si un bot emetteur est bloque ou retire pendant l'envoi, chaque MP en echec est retente avec un autre bot emetteur du membre present sur le serveur ; si aucun autre bot n'est disponible ou que tous echouent, le MP compte comme echoue. Seule la personne qui a ouvert le panel peut utiliser ses menus, et elle seule voit et utilise ses propres bots émetteurs.

## Pas de préréglage automatique

Le panel repart toujours de zéro à chaque ouverture de `.dmall` : message vide, aucun serveur coché, vitesse automatique. Les anciens choix (texte, serveurs, vitesse) ne sont plus pré-remplis. Seuls les bots émetteurs du membre restent enregistrés (`data/senders.json`).

## Permissions et intents

- **Ouvrir le panel** : aucune permission Discord requise ; tout membre du serveur peut ouvrir et utiliser son propre panel (le propriétaire du bot aussi).
- **Serveurs proposés** : tous les serveurs où les bots émetteurs du membre sont présents, sans permission Discord supplémentaire.
- **Ajouter ses bots emetteurs** : chaque membre lance `.dmall` et ajoute lui-même ses tokens dans son propre panel (chaque membre a ses bots, séparés de ceux des autres).
- **Bot Dmall** : permission **Envoyer des messages** dans le salon du panel.
- **Developer Portal du bot Dmall** : activer **Message Content Intent** et **Server Members Intent**.
- **Bots emetteurs** : ils doivent etre sur le serveur a cibler et avoir l'intent **Server Members Intent** active (sinon la liste des membres est incomplete et le panel l'indique). Utilise de preference tes propres bots.

## Données

- `data/dmoptout.json` : liste des membres qui ont refuse les MP (`.dm off`). Conserve lors des mises a jour du bot.
- `data/senders.json` : tokens des bots emetteurs, ranges par membre (`{ "users": { "<id membre>": ["token", ...] }, "off": { "<id membre>": ["token desactive", ...] } }`). `off` liste les bots decoches dans le menu (absents = tous actifs). Conserve lors des mises a jour du bot. Ne partage jamais ce fichier.
- `data/contacted.json` : membres deja contactes avec succes par chaque membre (`{ "users": { "<id membre>": ["<id cible>", ...] } }`), pour l'option **Nouveaux membres seulement**. Conserve lors des mises a jour.
- `data/stats.json` : statistiques cumulees par membre et derniers envois (10 gardes, 3 affiches). Conserve lors des mises a jour.
- Ancien format `{ "tokens": [...] }` : repris automatiquement pour le proprietaire du bot (`ownerId`).

## Limites

- Un membre qui a ses MP fermes (option Discord) apparait dans les echecs (« MP fermes »).
- Les bots ne recoivent pas de message prive.
- Les membres qui font `.dm off` sont exclus immediatement, meme pendant un envoi en cours.
- Le panel est garde en memoire : apres un redemarrage du bot, il faut relancer `.dmall` pour en ouvrir un nouveau (les exclusions `.dm off` et les bots emetteurs restent enregistres).
