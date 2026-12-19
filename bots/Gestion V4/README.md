# Bot Gestion V4 (NexStudio)

Bot Discord **100 % préfixe** (aucune commande slash) avec **178 commandes** de gestion, de modération et de configuration. Préfixe par défaut : `+` (modifiable avec `+prefix`).

Interface : tous les messages sont des **containers Components V2 gris** (`#747F8D`), **sans aucun émoji**, avec séparateurs, pied de page NexStudio et **sélecteurs interactifs** pour l'aide, la configuration, les panneaux de modules et les tickets.

## Démarrage

- Intents privilégiés à activer sur le Developer Portal : **Message Content Intent**, **Server Members Intent**, **Presence Intent**.
- Le fichier `config.js` est généré automatiquement par le manager dans `Buyer/<numéro>/config.js` (`prefix`, `ownerId`, `token`, `intents`, `partials`).
- Les réglages des serveurs sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
- Le rôle du bot doit être placé au-dessus des rôles à attribuer.
- Toutes les réponses utilisent des **containers Discord (Components V2) gris**.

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

## Panneaux améliorés

- `+help` (ouvre le **centre d'aide**) : container gris avec sélecteur de catégories (Accueil + 7 catégories) et sélecteurs de commandes ; `+help <catégorie>` et `+help <commande>` ouvrent directement la vue correspondante.
- `+panel` et `+config` ouvrent le **panneau de gestion** : container gris, sélecteur de modules (Accueil, Bienvenue, Soutien, Honeypot, Constructeur de container, Automod, Logs, Tickets, Vérification, Rôles par réaction, Réponses automatiques, Sticky, Suggestions, Invitations) présent sur toutes les vues, boutons Retour, Actualiser, Ouvrir le panneau et Fermer.
- `+joinsettings`, `+soutien`, `+honeypot` et `+container` ouvrent leurs panneaux interactifs dédiés (sélecteurs de salons, rôles, messages, sanction, boutons et formulaires) en style gris.
- `+ticketpanel` envoie un panneau avec **sélecteur de type de demande** (Aide, Bug, Suggestion, Autre) qui ouvre le ticket correspondant ; `+verifypanel` et `+reactionrolepanel` envoient leurs panneaux aux membres.
- Tous les boutons et menus sont neutres (gris), sans émoji, pour garder le même style que les containers. Les statuts sont écrits en toutes lettres (`Activé`, `Désactivé`, `Oui`, `Non`).

## Fichiers principaux

- `events/messageCreate.js` : automod → commandes préfixe → répondeur automatique / AFK → sticky.
- `events/interactionCreate.js` : aide (`hlp_`), panneaux (`pnl_`), tickets (`tk_`), vérification (`verify_`), suggestions (`sgt_`), puis interactions du constructeur de container.
- `events/ready.js` : démarrage du soutien, des invitations et restauration des bannissements temporaires.
- `src/prefix.js` : chargement du registre des 178 commandes et dispatch préfixe.
- `src/cmds/*.js` : les 7 modules de commandes.
- `src/help.js` : centre d'aide avec sélecteurs de catégories et de commandes.
- `src/panel.js` : panneau de gestion global avec sélecteur de modules sur chaque vue.
