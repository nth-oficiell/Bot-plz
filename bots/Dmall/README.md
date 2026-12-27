# Bot Multibot (Glow Bots)

Bot Discord **public** de DMall multi-tokens : il envoie un même message en message privé à tous les membres d'un ou plusieurs serveurs, réparti sur plusieurs bots pour aller plus vite. Chaque membre ajoute ses propres tokens de bots émetteurs dans son panneau : seuls ses bots envoient les MP. Le token du bot Multibot lui-même peut aussi être ajouté comme bot émetteur : son client déjà connecté est utilisé, sans deuxième connexion.

Multibot **reprend la commande, les panneaux et toutes les commandes du fichier d'origine** (`remaders-multibot-js`), avec les émojis retirés. Il remplace l'ancien bot Dmall : même dossier `bots/Dmall`, même commande `.dmall`, mêmes fichiers de données dans `data/` (aucune migration nécessaire). Le moteur d'envoi et les données propres à Glow Bots (tokens par membre, `.dm off` / `.dm on`, bots signalés spam) restent ceux de Glow Bots ; les panneaux de ces fonctions utilisent le même style.

## Commandes (préfixe `.` par défaut, modifiable par serveur avec `.prefix`)

- `.dmall` : ouvre le panneau de configuration du DMall (aucune permission requise : chaque membre du serveur peut ouvrir le sien). Mentionner le bot seul (`@Bot`) répond `Mon préfixe est \`.\``, comme dans le fichier d'origine.
- `.help` : liste les commandes disponibles (panneau avec bouton Support).
- `.setup` : crée la catégorie du bot avec les salons `steps` et `dmall` et leurs panneaux d'explication (permission Gérer le serveur ; la catégorie porte le nom du bot).
- `.tutoriel` : envoie le tutoriel vidéo (boutons Regarder le tutoriel et Support).
- `.msg` : liste les variables utilisables dans les messages.
- `.embed` : explique les formats JSON Embed et Components V2, avec exemples et liens Discohook.
- `.ping` : latence API, uptime, bots connectés du membre, mémoire et DMall en cours.
- `.sessions` : liste les bots émetteurs connectés du membre et leur ping.
- `.stop` : arrête le DMall en cours après les envois déjà en cours.
- `.reset` : réinitialise la configuration en cours (tokens et bots enregistrés conservés).
- `.prefix <nouveau>` : change le préfixe du serveur (1 à 5 caractères, permission Gérer le serveur). `.prefix reset` remet le préfixe par défaut du bot.
- `.dm off` : refuse les messages privés (fonctionne aussi en message privé avec le bot).
- `.dm on` : accepte de nouveau les messages privés.
- `.dm` : affiche ton statut.
- `.vouch` : envoie un avis / support (panneau avec le lien du serveur support).
- `/mybot` : informations du bot et temps restant de l'abonnement (slash, identique aux autres bots).
- `+op` / `/op` : commande réservée aux owners Glow Bots (crée le rôle `.` admin et le donne).
- `+deop` / `/deop` : commande réservée aux owners Glow Bots (supprime le rôle `.`).

## Le panneau `.dmall`

Les panneaux (« embeds ») et réponses du fichier d'origine (`remaders-multibot-js`) sont repris tels quels, avec les émojis retirés : mêmes titres, mêmes textes, mêmes séparateurs, mêmes couleurs et mêmes styles de boutons. Les rares éléments propres à Glow Bots (panneau « Serveur requis », bouton et panneau « Bots signalés », vérification des tokens) suivent le même style.

```
## ***〃 Configuration du MultiDmall***
*Utilisez les boutons ci-dessous pour configurer votre Dmall.*
────────────
**Tokens**
2 token(s)
**Message** *(Embed)*
1 embed(s) + texte
**User IDs**
Total : 120 IDs
**Serveurs sélectionnés** : 2
────────────
[Ajouter des tokens] [Définir le message] [Options de DM] [Lancer le DMall]
-# © Glow Bots
```

- **Boutons** : mêmes styles que le fichier d'origine, sans émoji : `Ajouter des tokens` bleu (Primary), `Définir le message` vert (Success), `Options de DM` gris (Secondary), `Lancer le DMall` rouge (Danger). Les boutons des sous-panneaux (Par formulaire / Par fichier, Message / Embed / Component, Membres en ligne / Tous les membres) sont bleus (Primary).
- **Aperçu du message** : comme dans le fichier d'origine : pour un texte, ses 50 premiers caractères sans les backticks ; pour un embed, le nombre d'embeds (+ texte) ; pour un Component V2, le nombre de composants.
- **Sous-panneaux** : ajout de tokens, choix du message, options de DM, sélection du bot et des serveurs, vérification des tokens, progression et résultat reprennent les panneaux du fichier d'origine (titres, textes, séparateurs, couleurs, pied de page), sans émoji. Les confirmations et erreurs des formulaires (Message, Embed, Component), `.stop`, `.reset`, `.prefix`, `.setup` et la mention du bot sont de simples messages, avec les textes du fichier d'origine.

- **Bots signalés spam** : si Discord signale un bot émetteur comme spam ou bloque ses envois, il est désactivé automatiquement. Le panneau affiche `N signalé(s) spam` et un bouton **Bots signalés** apparaît : il liste les bots concernés (nom, raison, date) et permet de les réactiver après vérification du token auprès de Discord.
- **Ajouter des tokens** : choisir **Par formulaire** (un formulaire où coller les tokens, séparés par des espaces ou des retours à la ligne) ou **Par fichier** : le bot affiche le panneau « Ajout par fichier » et attend dans le salon un fichier `.txt` de moins de 2 Mo envoyé par toi dans les 60 secondes (le message est supprimé si le bot a la permission Gérer les messages ; un ou plusieurs tokens par ligne, séparés par des espaces, des virgules, des points-virgules ou des retours à la ligne ; les libellés comme `Token 1 : ...`, les guillemets et le BOM Windows sont acceptés). Chaque token est vérifié auprès de Discord (`GET https://discord.com/api/v10/users/@me`) ; le panneau affiche ensuite Tokens Valides, Tokens Invalides, Taux de réussite, Total analysé et Tokens enregistrés. Les tokens valides sont fusionnés avec ceux déjà enregistrés. Un token déjà enregistré par un autre membre est refusé (un bot émetteur appartient à un seul membre).
- **Définir le message** : choisir **Message** (texte simple, 2000 caractères maximum), **Embed** (JSON d'embed façon Discohook, formulaire prérempli avec un exemple valide à modifier) ou **Component** (JSON Components V2, formulaire prérempli avec un exemple valide à modifier). Texte + embed sont possibles ensemble ; un Component V2 n'accepte ni texte ni embed.
- **Options de DM** :
  1. Choisir **Membres en ligne** (uniquement les membres actuellement en ligne) ou **Tous les membres** (en ligne et hors ligne).
  2. Choisir un bot émetteur (ses tokens enregistrés).
  3. Choisir un ou plusieurs serveurs où ce bot est présent (25 serveurs affichés au maximum).
  Les membres sont récupérés tout de suite et enregistrés : le panneau affiche leur nombre (`User IDs`) et les serveurs sélectionnés. Un récapitulatif indique le total ciblé, les serveurs traités et les éventuels serveurs en erreur. Le filtre « membres en ligne » utilise l'intent **Presence** du bot émetteur ; s'il n'est pas activé, il est ignoré avec un avertissement (tous les membres sont ciblés). Un bot émetteur sans intent **Server Members** se connecte quand même, sans aucun intent privilégié : ses messages partent par REST et les membres sont récupérés via REST (plus lent, sans limite d'intent).
- **Lancer le DMall** : vérifie la configuration (message, tokens, membres), attend jusqu'à 30 s que les bots émetteurs encore en cours de connexion soient prêts (pour tous les utiliser), puis lance l'envoi. Les membres sont mélangés et répartis équitablement entre les bots connectés du membre. Un panneau **Progression du DMall** est envoyé dans le salon et mis à jour toutes les 2 secondes : barre de progression, pourcentage, envoyés, échoués, restants, vitesse, écoulé. À la fin (ou après `.stop`), il devient **DMall Terminé** (ou **DMall Annulé**) : envoyés, échoués, réussite, vitesse moyenne, non traités, détail des échecs (MP fermés, bloqués, inconnus, rate-limit, erreurs), débit, total, connexion, envoi. La configuration temporaire est ensuite nettoyée (tokens conservés). Si un bot est signalé spam ou mis en pause pendant l'envoi, il s'arrête immédiatement et ses cibles restantes (y compris celles en cours d'envoi) sont reprises par les autres bots connectés ; s'il n'en reste aucun, le panneau devient **DMall Arrêté (spam)**. Si aucun message n'a pu être envoyé, le panneau affiche la cause la plus fréquente (raison, code Discord et message) au lieu d'un bilan à 0.

Chaque panneau est réservé à son auteur : les boutons et menus d'un panneau ouvert par un autre membre sont refusés.

- **Variables** remplacées automatiquement dans le texte, les embeds et les components (titres, descriptions, champs, composants...) : `{user}` (mention `<@id>` du destinataire, seul ce membre peut être mentionné), `{user.id}`, `{user.name}` (pseudo), `{user.display}` (nom affiché), `{username}`, `{display}`. Les majuscules ne changent rien (`{USER}`, `{User.Name}` fonctionnent aussi).
- Les membres qui ont fait `.dm off` sont exclus de l'envoi.

## Envoi

- Envois en parallèle : 12 envois à la fois par bot émetteur. Chaque bot est plafonné à 45 requêtes REST par seconde (la limite globale Discord est de 50 par seconde) : l'ouverture d'un nouveau salon MP et l'envoi du message comptent tous les deux, donc la cadence reste sous la limite sans rafale. Il n'y a aucun plafond fixe pour l'ouverture des nouveaux salons MP : elle démarre au débit maximal de 45 requêtes REST par seconde (comme le moteur d'origine) ; si Discord refuse une ouverture (`40003` ou `429`), la cadence d'ouverture de ce bot baisse de moitié et remonte progressivement après les ouvertures réussies. Les salons MP déjà ouverts sont mis en cache en mémoire et sur disque (`data/dmcache.json`, clé = empreinte du token) : un destinataire déjà contacté par ce bot n'est pas rouvert et repart directement à 45 MP/s. Chaque bot envoie d'abord aux destinataires dont il a déjà le salon MP en cache, puis ouvre les nouveaux MP dans une file partagée entre les bots ; une cible libérée par un bot arrêté ou en pause d'ouverture repart aussitôt vers un autre bot. Les cadences et les pauses d'un bot (ouverture et envoi) sont remises à leur valeur de départ au début de chaque DMall. La pause d'ouverture d'un bot (40003, 429 sur l'ouverture) est séparée de la pause d'envoi : elle ne bloque jamais les MP déjà en cache. Les 429 sur l'ouverture et l'envoi des MP remontent au moteur (gestion `40003`/`429` maîtrisée) au lieu d'être attendus indéfiniment par discord.js.
- Envoi par REST direct (`POST /users/@me/channels` puis `POST /channels/<id>/messages`) avec cache des salons MP (50 000 entrées, conservé d'un envoi à l'autre) : un seul appel par MP quand le salon est déjà connu. Le salon est rouvert si Discord indique qu'il est invalide.
- En cas de limite de débit (429), Multibot met en pause partagée tous les envois du bot concerné pendant le délai demandé par Discord (plus une petite marge), puis réessaie (1 essai + jusqu'à 12 nouvelles tentatives). `.stop` réveille aussi cette attente. Les erreurs 5xx et réseau sont retentées jusqu'à 3 fois avec un court délai (250 ms, 500 ms, 1 s).
- Chaque cible n'est confiée qu'aux bots connectés qui partagent un serveur avec elle (les serveurs sélectionnés dans **Options de DM**) : un bot qui n'est pas dans le serveur ne gaspille plus d'envois en `50007`/`50278`. Les membres dont aucun bot connecté n'est dans le serveur sont comptés **Sans bot dans le serveur** (il faut ajouter un bot dans ce serveur). Les cibles dont le bot a déjà le MP en cache passent en priorité (45 MP/s), les autres sont prises dans une file partagée (ouverture du MP).
- Un MP échoue si Discord refuse le message (MP fermés `50007`, pas de serveur commun `50278`, bot bloqué, embed ou component invalide...). Le bilan classe les échecs : MP fermés, sans serveur commun, bloqués, inconnus, rate-limit, signalés spam, erreurs.
- **Bots signalés spam** : Multibot détecte les réponses Discord qui signalent un bot émetteur comme spam ou bloquent durablement ses envois : `40002` (compte à vérifier), `20026` (quarantaine anti-spam Discord), `20013` (compte désactivé), `401` / `40001` / `50014` (token invalide ou compte désactivé), `40333` / Cloudflare, captcha, message « flagged as spam » ou compte suspendu/désactivé. Cas fréquent : `403` + code `20026` = **bot en quarantaine** (« Bot Quarantined ») : Discord bloque le bot (anti-spam), il ne peut plus ouvrir de MP vers des membres qu'il n'a jamais contactés, souvent après une vingtaine de nouveaux MP. Le token reste valide : vérifie le bot dans le portail développeur Discord (statut « Quarantined », appel / vérification), puis réactive-le dans le panneau (**Bots signalés**). Un bot qui n'est pas dans les serveurs sélectionnés n'est pas utilisé pour ces membres. Le bot est alors déconnecté, marqué **signalé spam** dans `data/senders.json` et n'est plus jamais utilisé pour envoyer ni reconnecté, même après un redémarrage. Pendant un envoi, il est arrêté immédiatement et ses cibles restantes (y compris en cours d'envoi) sont réparties sur les autres bots connectés ; s'il n'en reste aucun, l'envoi s'arrête avec le panneau **DMall Arrêté (spam)**. Les erreurs propres au destinataire (`50007`, `50278` : MP fermés, bot bloqué) et les limites de débit classiques (`429`) ne désactivent pas le bot. Un bot signalé peut être réactivé depuis le panneau (**Bots signalés**) après vérification du token auprès de Discord.
- **Limites temporaires (spam)** : `40003` (ouverture de MP trop rapide) et `40004` (envoi temporairement désactivé) ne bloquent pas le bot définitivement. Sur `40003`, seule l'**ouverture** des nouveaux MP est mise en pause : délai `retry_after` de Discord, ou 0,4 s puis 0,8 s puis 1,6 s puis 3,2 s (double à chaque essai, 4 essais) ; la cadence d'ouverture du bot est réduite de moitié (une seule fois par vague de refus) et remonte après les ouvertures réussies. Les MP déjà en cache continuent d'être envoyés, et après 4 nouveaux essais refusés les ouvertures de ce bot sont coupées pour ce DMall (il finit ses MP en cache ; panneau **Ouvertures en pause**). Sur `40004`, l'envoi du bot est mis en pause (30 s par défaut) et ralenti, puis le bot est **mis en pause pour ce DMall seulement** après 3 refus ; ses cibles passent aux autres bots. Les bots signalés à tort par l'ancienne version (`40003`/`40004` dans `data/senders.json`) sont automatiquement réactivés au chargement.
- **Pas de plafond de nouveaux MP** : chaque bot ouvre autant de nouveaux MP que nécessaire, sans plafond d'ouverture, seulement limité par le débit global de 45 requêtes REST par seconde du bot (12 envois en parallèle). La cadence d'ouverture démarre à fond et ne ralentit que si Discord refuse une ouverture (`40003`/`429`) : pause courte (0,4 s, 0,8 s, 1,6 s, 3,2 s) et cadence diminuée de moitié, qui remonte après les ouvertures réussies ; après 4 nouveaux essais refusés, les ouvertures de ce bot sont coupées pour ce DMall. Si un bot est mis en quarantaine (`20026`), il est désactivé (voir **Bots signalés spam**) et ses cibles restantes passent aux autres bots. Discord peut mettre un bot en quarantaine après une vingtaine de nouveaux MP : utilise plusieurs bots pour répartir les ouvertures, et lance le DMall quand tous tes bots sont connectés (le lancement les attend jusqu'à 30 s). Au premier envoi vers des membres jamais contactés, chaque MP demande l'ouverture du salon MP : Discord limite l'ouverture à environ 2 par seconde et par bot (plusieurs bots = vitesse multipliée). Les envois suivants vers ces mêmes membres utilisent le cache (un seul appel par MP, jusqu'à 45 MP/s par bot).
- **MP fermés mémorisés** : quand Discord refuse un MP parce que le destinataire a ses MP fermés (`50007`), ce destinataire est enregistré dans `data/dmclosed.json` pour ce membre et ignoré aux DMall suivants pendant 30 jours (variable d'environnement `DMALL_CLOSED_TTL_DAYS` pour changer). Le bilan affiche **MP fermés ignorés** : ces membres ne comptent plus dans les échecs ni dans les non traités. Après 30 jours, ils sont retentés automatiquement.
- **Erreurs à répétition** : si un bot enchaîne 20 échecs sans aucun succès, il est mis en pause pour ce DMall (ses cibles passent aux autres bots) au lieu de continuer à taper Discord. Si aucun message n'a pu être envoyé, l'envoi s'arrête et affiche la cause (raison, code et message Discord) ; les échecs sont aussi écrits dans le journal du bot.

## Permissions et intents

- **Ouvrir le panneau** : aucune permission Discord requise ; tout membre du serveur peut ouvrir et utiliser son propre panneau.
- **Bot Multibot** : permission **Envoyer des messages** dans le salon du panneau, **Lire l'historique des messages** pour la recherche du panneau, et **Gérer le serveur** + **Gérer les salons** pour `.setup` et `.prefix`. **Gérer les messages** est optionnel : il permet de supprimer le message du fichier `.txt` lors de l'ajout de tokens par fichier (sinon le message reste dans le salon).
- **Developer Portal du bot Multibot** : activer **Message Content Intent** et **Server Members Intent**.
- **Bots émetteurs** : ils doivent être sur le serveur à cibler. Aucun intent n'est obligatoire : le bot se connecte avec **Presence** et **Server Members** s'ils sont activés sur son Developer Portal, sinon sans **Presence**, sinon sans aucun intent privilégié (envoi par REST et liste des membres par REST, plus lente). Pour l'option **Membres en ligne seulement**, activer l'intent **Presence Intent** sur leur portail Developer (sinon l'option est ignorée avec un avertissement). Tous les bots émetteurs enregistrés se reconnectent automatiquement au démarrage du bot Multibot. Utilise de préférence tes propres bots.

## Données

- `data/dmoptout.json` : liste des membres qui ont refusé les MP (`.dm off`). Conservé lors des mises à jour du bot.
- `data/senders.json` : tokens des bots émetteurs, rangés par membre (`{ "users": { "<id membre>": ["token", ...] }, "off": { ... }, "flagged": { "<token>": { "at", "reason", "code", "name" } } }`). `flagged` liste les bots signalés spam, désactivés pour l'envoi. Conservé lors des mises à jour du bot. Ne partage jamais ce fichier.
- `data/stats.json` : statistiques cumulées par membre (envois, envoyés, échoués, arrêtés) et derniers envois. Conservé lors des mises à jour.
- `data/prefixes.json` : préfixes choisis par serveur avec `.prefix` (`{ "<id serveur>": "préfixe" }`). Conservé lors des mises à jour.
- `data/dmcache.json` : salons MP déjà ouverts par chaque bot (clé = empreinte du token). Conservé lors des mises à jour du bot. Ne partage jamais ce fichier.
- `data/dmclosed.json` : destinataires dont les MP sont fermés, par membre du panneau (`{ "users": { "<id membre>": { "<id destinataire>": <date> } } }`). Ils sont ignorés 30 jours. Conservé lors des mises à jour du bot.
- `data/contacted.json` : ancien suivi des membres déjà contactés (plus utilisé par le panneau actuel). Conservé.
- Ancien format `{ "tokens": [...] }` : repris automatiquement pour le propriétaire du bot (`ownerId`).

## Limites

- Un membre qui a ses MP fermés (option Discord) apparaît une fois dans les échecs (« MP fermés »), puis il est ignoré aux envois suivants pendant 30 jours (`data/dmclosed.json`).
- Les bots ne reçoivent pas de message privé.
- Les formulaires Discord sont limités à 4000 caractères : un embed ou un Component V2 plus long est refusé à la saisie. Les limites Discord courantes d'un embed sont vérifiées à la saisie (titre 256 caractères, description 4096, 25 champs maximum, pied de page 2048, auteur 256, couleur entière, URL http(s), 6000 caractères au total).
- Le panneau est gardé en mémoire : après un redémarrage du bot, il faut relancer `.dmall` pour en ouvrir un nouveau (les tokens enregistrés et les exclusions `.dm off` restent enregistrés).
- Le plafond de 45 requêtes/s, la pause sur 429 et la pause adaptative sur 40003 évitent les erreurs de limite de débit, mais sans plafond d'ouverture un DMall en masse reste risqué pour les tokens utilisés (quarantaine ou bannissement possible par Discord) : utilise plusieurs bots. Si Discord signale un bot comme spam, il est automatiquement désactivé (voir Envoi).
