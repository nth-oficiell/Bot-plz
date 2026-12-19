# Bot Gestion V4 (NexStudio)

Bot Discord **100 % préfixe** (aucune commande slash) avec **178 commandes** de gestion, de modération et de configuration. Préfixe par défaut : `+` (modifiable avec `+prefix`).

Interface : **containers Components V2** avec titre `##`, séparateurs, **sélecteurs**, texte court, boutons colorés et pied de page `-# © NexStudio`, dans le style pro du bot Gestion. Les messages généraux sont blancs (`#FFFFFF`) ; les panneaux `joinsettings`, `soutien`, `honeypot`, `container` et `tickets` sont **gris** (`#99AAB5`). Aucun émoji.

## Démarrage

- Intents privilégiés à activer sur le Developer Portal : **Message Content Intent**, **Server Members Intent**, **Presence Intent**.
- Le fichier `config.js` est généré automatiquement par le manager dans `Buyer/<numéro>/config.js` (`prefix`, `ownerId`, `token`, `intents`, `partials`).
- Les réglages des serveurs sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
- Le rôle du bot doit être placé au-dessus des rôles à attribuer.
- Toutes les réponses utilisent des **containers Discord (Components V2)** avec pied `© NexStudio` (gris `#99AAB5` pour les panneaux de configuration, blanc pour le reste).

## Préfixe, owners et buyers

- `+prefix` : afficher le préfixe actuel, le préfixe global et celui de `config.js`.
- `+prefix <nouveau>` ou `+prefix set <nouveau>` : changer le préfixe pour tous les serveurs (1 à 5 caractères).
- `+prefix serveur <nouveau>` : changer le préfixe seulement sur le serveur actuel.
- `+prefix reset` : revenir au préfixe par défaut de `config.js`.
- Mentionner le bot fonctionne aussi comme préfixe : `@Bot help`.
- Autorisé : propriétaire du serveur, administrateur, permission Gérer le serveur, owner ou buyer du bot.
- `+owner`, `+owneradd`, `+ownerremove`, `+ownerinfo` : gérer les propriétaires du bot (le propriétaire principal vient de `config.js`).
- `+buyer`, `+buyeradd`, `+buyerremove`, `+buyerinfo`, `+buyerclear` : gérer les buyers du bot (accès à la gestion et aux commandes owner/buyer).
- `+maintenance [on|off] [message]` : bloquer l'utilisation du bot pour les membres (owners, buyers et administrateurs restent autorisés).
- `+backup` : envoyer une sauvegarde JSON des réglages.

Les owners et buyers contournent les permissions ; les autres membres doivent avoir les permissions Discord ou les rôles de modération configurés (`+modroleadd`).

## Les 178 commandes préfixe

### Général (22)
`help`, `ping`, `botinfo`, `uptime`, `serverinfo`, `membercount`, `userinfo`, `avatar`, `banner`, `roleinfo`, `channelinfo`, `roles`, `emojis`, `stats`, `boosters`, `inviteinfo`, `botinvite`, `servericon`, `serverbanner`, `ids`, `perms`, `finduser`.

### Owner (12)
`owner`, `owneradd`, `ownerremove`, `ownerinfo`, `buyer`, `buyeradd`, `buyerremove`, `buyerinfo`, `buyerclear`, `prefix`, `maintenance`, `backup`.

### Configuration (38)
`config`, `panel`, `logs`, `setlogs`, `logevents`, `autorole`, `autoroleadd`, `autoroleremove`, `autoroleclear`, `modrole`, `modroleadd`, `modroleremove`, `modroleclear`, `muterole`, `setmuterole`, `setleave`, `leave`, `antilink`, `antiinvite`, `antispam`, `anticaps`, `antimention`, `automodseuils`, `automodexempt`, `badwords`, `badwordadd`, `badwordremove`, `badwordclear`, `joinsettings`, `soutien`, `honeypot`, `container`, `ghostping`, `ghostpingadd`, `ghostpingremove`, `ghostpingclear`, `variables`, `testwelcome`.

### Fonctionnalités (36)
`ticketpanel`, `ticketconfig`, `ticketclose`, `ticketadd`, `ticketremove`, `ticketclaim`, `ticketrename`, `tickettranscript`, `ticketlist`, `verify`, `verifyrole`, `verifypanel`, `verifytoggle`, `reactionrole`, `reactionroleadd`, `reactionroleremove`, `reactionroleclear`, `reactionrolepanel`, `autoresponder`, `autoresponderadd`, `autoresponderremove`, `autoresponderclear`, `sticky`, `stickyadd`, `stickyremove`, `suggestionconfig`, `suggestion`, `suggestionaccept`, `suggestionrefuse`, `suggestionlist`, `webhook`, `webhookcreate`, `webhookdelete`, `invitesconfig`, `invitesleaderboard`, `invitesstats`.

### Modération (49)
`ban`, `tempban`, `softban`, `unban`, `kick`, `mute`, `unmute`, `warn`, `warnings`, `unwarn`, `clearwarnings`, `modlogs`, `banlist`, `mutedlist`, `clear`, `purge`, `purgebots`, `purgeuser`, `purgeliens`, `purgefiles`, `purgecontains`, `slowmode`, `lock`, `unlock`, `lockall`, `unlockall`, `hide`, `unhide`, `hideall`, `unhideall`, `nuke`, `addrole`, `removerole`, `inrole`, `roleaddall`, `roleremoveall`, `voicekick`, `voicemove`, `voicemute`, `voiceunmute`, `deafen`, `undeafen`, `moveall`, `voicekickall`, `nick`, `resetnick`, `snipe`, `editsnipe`, `clearsnipe`.

### Messages (8)
`say`, `embed`, `annonce`, `poll`, `pin`, `unpin`, `topic`, `rename`.

### Utilitaires (13)
`calc`, `timestamp`, `remind`, `random`, `choose`, `afk`, `createchannel`, `deletechannel`, `createrole`, `deleterole`, `rolecolor`, `rolename`, `password`.

## Panneaux style autres bots

- `+help` : container blanc compact style Gestion : titre, liste des 7 catégories, sélecteur **Choisir une catégorie** (Accueil + catégories avec description courte) et pied `-# © NexStudio`. Chaque catégorie s'affiche en liste compacte `• \`+commande usage\`` + `└ description courte` (45 caractères max), avec le même sélecteur pour changer de catégorie. `+help <commande>` ouvre une fiche courte avec le sélecteur.
- `+panel` et `+config` ouvrent un **panneau blanc compact** : titre Configuration, résumé en 5 lignes (préfixe, modules actifs, états principaux), **deux sélecteurs** (Catégorie : Accueil, Salons, Automatisation, Communauté ; puis modules du groupe) et pied `-# © NexStudio`.
- Chaque module s'ouvre sur une vue courte : titre, état en quelques lignes (sans paragraphe de description), sélecteurs Catégorie + Module et un bouton coloré (Ouvrir, Activer en vert, Désactiver en rouge) ou un sélecteur d'options (Automod, Logs). La navigation passe par les sélecteurs, sans bouton Retour.
- 21 vues : Bienvenue, Départ, Soutien, Honeypot, Container, Ghostping, Automod, Seuils, Exemptions, Mots interdits, Logs, Répondeur, Sticky, Tickets, Vérification, Réactions, Suggestions, Invitations, Autorole, Modrole, Mute.
- Les commandes de configuration ouvrent directement leur panneau : `+logs`, `+automodseuils`, `+automodexempt`, `+badwords`, `+autorole`, `+modrole`, `+muterole`, `+setmuterole`, `+leave`, `+setleave`, `+antilink`, `+antiinvite`, `+antispam`, `+anticaps`, `+antimention`, `+ghostping`, `+ticketconfig`, `+verify`, `+invitesconfig`, `+suggestionconfig` (sans argument).
- `+joinsettings` : panneau gris compact avec 3 lignes d'état, sélecteur d'actions (Actualiser, Salon, Message serveur, Suppression serveur, Message MP, Suppression MP), sélecteur de type (Message normal, Embed, Retour) et boutons colorés Sauvegarder / Serveur / MP. Le constructeur d'embed garde son sélecteur et utilise un embed gris par défaut.
- `+soutien` : panneau gris avec sections Statut Discord et Tag du serveur (boutons Activer/Désactiver), sélecteurs de rôle statut et tag, compteur et sélecteur des messages acceptés, boutons Ajouter et Vider.
- `+honeypot` : panneau gris avec statut et bouton Activer/Désactiver, sélecteurs salon piège, salon des logs et sanction, bouton Réinitialiser.
- `+container` : constructeur avec aperçu gris par défaut, sélecteur Ajouter ou modifier (9 options), boutons colorés Valider / Retirer / Annuler / Réinitialiser et modales courtes.
- `+ticketconfig` (sans argument) ouvre un panneau gris avec sélecteurs Catégorie, Salon des logs et Rôles staff, boutons Activer/Désactiver et Actualiser. Il s'ouvre aussi depuis Configuration > Tickets > Configurer.
- `+ticketpanel` envoie un panneau gris avec sélecteur de 4 types (Aide, Bug, Suggestion, Autre) ; les tickets ont les boutons Réclamer (bleu) et Fermer (rouge) ; `+verifypanel` a un bouton vert Se vérifier ; les suggestions ont Pour (vert) et Contre (rouge).
- Aucun émoji dans les textes, boutons ou menus. Les statuts sont écrits en toutes lettres (`Activé`, `Désactivé`).
- Le bot ne réagit qu'au préfixe actif : un changement global (`+prefix !`) désactive l'ancien préfixe, et un préfixe serveur (`+prefix serveur .`) remplace le préfixe global sur ce serveur.

## Fichiers principaux

- `events/messageCreate.js` : automod → commandes préfixe → répondeur automatique / AFK → sticky.
- `events/interactionCreate.js` : aide (`hlp_`), panneaux (`pnl_`), tickets (`tk_`), vérification (`verify_`), suggestions (`sgt_`), puis interactions du constructeur de container.
- `events/ready.js` : démarrage du soutien, des invitations et restauration des bannissements temporaires.
- `src/prefix.js` : chargement du registre des 178 commandes et dispatch préfixe.
- `src/cmds/*.js` : les 7 modules de commandes.
- `src/help.js` : centre d'aide compact avec sélecteur de catégories sur chaque vue.
- `src/panel.js` : panneau de gestion compact avec sélecteurs de catégories et de modules sur chaque vue.
