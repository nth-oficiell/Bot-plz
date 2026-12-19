# Bot Gestion V4 (NexStudio)

Bot Discord **public 100 % préfixe** (aucune commande slash) avec **170 commandes** de gestion, de modération et de configuration. Préfixe par défaut : `+`, modifiable **par serveur** avec `+prefix` (permission Gérer le serveur ou Administrateur).

Interface : **containers Components V2** avec titre `##`, séparateurs, **sélecteurs**, texte court, boutons colorés et pied de page `-# © NexStudio`, dans le style pro du bot Gestion. **Tout est gris** (`#99AAB5`) : messages généraux, logs, aide, panneau de configuration, panneaux `joinsettings`, `soutien`, `honeypot`, `container`, `tickets` et embeds. Tous les sélecteurs et boutons sont placés **dans** le container gris. Aucun émoji.

## Démarrage

- Intents privilégiés à activer sur le Developer Portal : **Message Content Intent**, **Server Members Intent**, **Presence Intent**.
- Le fichier `config.js` est généré automatiquement par le manager dans `Buyer/<numéro>/config.js` (`prefix`, `token`, `intents`, `partials`). `ownerId` n'est pas utilisé pour les permissions.
- Les réglages des serveurs sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
- Le rôle du bot doit être placé au-dessus des rôles à attribuer.
- Toutes les réponses utilisent des **containers Discord (Components V2)** gris (`#99AAB5`) avec pied `© NexStudio`.

## Préfixe et permissions Discord

- Bot public : pas de commande `+owner`, `+buyer`, `+maintenance` ni `+backup`.
- `+prefix` : afficher le préfixe du serveur et le préfixe par défaut.
- `+prefix <nouveau>` : changer le préfixe du serveur actuel (1 à 5 caractères, sans espace).
- `+prefix reset` : revenir au préfixe par défaut de `config.js` pour ce serveur.
- Mentionner le bot fonctionne aussi comme préfixe : `@Bot help`.
- Toutes les configurations sont **par serveur** (`data/guilds.json`), il n'y a plus de préfixe global.
- Seules les **permissions Discord** comptent (Administrateur inclus) et les rôles de modération configurés (`+modroleadd`) ; aucun contournement owner/buyer. Le propriétaire du serveur garde son rôle habituel sans bypass spécial.
- `prefix` : permission Gérer le serveur ou Administrateur.

## Les 170 commandes préfixe

### Général (25)
`help`, `onepage`, `ping`, `botinfo`, `uptime`, `serverinfo`, `membercount`, `userinfo`, `avatar`, `banner`, `roleinfo`, `channelinfo`, `roles`, `emojis`, `stats`, `boosters`, `inviteinfo`, `botinvite`, `servericon`, `serverbanner`, `ids`, `perms`, `finduser`, `channels`, `pins`.

### Configuration (37)
`config`, `panel`, `prefix`, `logs`, `setlogs`, `logevents`, `autorole`, `autoroleadd`, `autoroleremove`, `autoroleclear`, `modrole`, `modroleadd`, `modroleremove`, `modroleclear`, `muterole`, `setmuterole`, `setleave`, `leave`, `antilink`, `antiinvite`, `antispam`, `anticaps`, `antimention`, `automod`, `automodseuils`, `automodexempt`, `badwords`, `badwordadd`, `badwordremove`, `badwordclear`, `joinsettings`, `soutien`, `honeypot`, `container`, `ghostping`, `variables`, `testwelcome`.

### Fonctionnalités (36)
`ticketpanel`, `ticketconfig`, `ticketclose`, `ticketadd`, `ticketremove`, `ticketclaim`, `ticketrename`, `tickettranscript`, `ticketlist` (plus alias préfixe `+ticket`, `+tickets`, `+claim`, `+unclaim`, `+close`, `+reopen`, `+rename`, `+transcript`, `+stars`, `+ticketadd`, `+ticketremove` du système Gestion), `verify`, `verifyrole`, `verifypanel`, `verifytoggle`, `reactionrole`, `reactionroleadd`, `reactionroleremove`, `reactionroleclear`, `reactionrolepanel`, `autoresponder`, `autoresponderadd`, `autoresponderremove`, `autoresponderclear`, `sticky`, `stickyadd`, `stickyremove`, `suggestionconfig`, `suggestion`, `suggestionaccept`, `suggestionrefuse`, `suggestionlist`, `webhook`, `webhookcreate`, `webhookdelete`, `invitesconfig`, `invitesleaderboard`, `invitesstats`.

### Modération (51)
`ban`, `tempban`, `softban`, `unban`, `kick`, `mute`, `unmute`, `warn`, `warnings`, `unwarn`, `clearwarnings`, `modlogs`, `banlist`, `baninfo`, `mutedlist`, `clear`, `purge`, `purgebots`, `purgeuser`, `purgeliens`, `purgefiles`, `purgeembeds`, `purgecontains`, `slowmode`, `lock`, `unlock`, `lockall`, `unlockall`, `hide`, `unhide`, `hideall`, `unhideall`, `nuke`, `addrole`, `removerole`, `inrole`, `roleaddall`, `roleremoveall`, `voicekick`, `voicemove`, `voicemute`, `voiceunmute`, `deafen`, `undeafen`, `moveall`, `voicekickall`, `nick`, `resetnick`, `snipe`, `editsnipe`, `clearsnipe`.

### Messages (8)
`say`, `embed`, `annonce`, `poll`, `pin`, `unpin`, `topic`, `rename`.

### Utilitaires (13)
`calc`, `timestamp`, `remind`, `random`, `choose`, `afk`, `createchannel`, `deletechannel`, `createrole`, `deleterole`, `rolecolor`, `rolename`, `password`.

## Panneaux style autres bots

- `+help` : container gris compact style Gestion : titre, liste des 6 catégories, sélecteur **Choisir une catégorie** (Accueil + catégories avec description courte) et pied `-# © NexStudio`. Chaque catégorie s'affiche en liste compacte `• \`+commande usage\`` + `└ description courte` (45 caractères max), avec le même sélecteur pour changer de catégorie. `+help <commande>` ouvre une fiche courte avec le sélecteur.
- `+onepage` : affiche **toutes les commandes du bot sur une seule page** (container gris, une ligne par catégorie avec toutes les commandes).
- `+panel` et `+config` ouvrent un **panneau gris compact** : titre Configuration, résumé en 5 lignes (préfixe, modules actifs, états principaux), **deux sélecteurs** (Catégorie : Accueil, Salons, Automatisation, Communauté ; puis modules du groupe) et pied `-# © NexStudio`.
- Chaque module s'ouvre sur une vue courte : titre, état en quelques lignes (sans paragraphe de description), sélecteurs Catégorie + Module et un bouton coloré (Ouvrir, Activer en vert, Désactiver en rouge) ou un sélecteur d'options (Automod, Logs). La navigation passe par les sélecteurs, sans bouton Retour.
- 21 vues : Bienvenue, Départ, Soutien, Honeypot, Container, Ghostping, Automod, Seuils, Exemptions, Mots interdits, Logs, Répondeur, Sticky, Tickets, Vérification, Réactions, Suggestions, Invitations, Autorole, Modrole, Mute.
- Les commandes de configuration ouvrent directement leur panneau : `+logs`, `+automod`, `+automodseuils`, `+automodexempt`, `+badwords`, `+autorole`, `+modrole`, `+muterole`, `+setmuterole`, `+leave`, `+setleave`, `+antilink`, `+antiinvite`, `+antispam`, `+anticaps`, `+antimention`, `+ghostping`, `+ticketconfig`, `+verify`, `+invitesconfig`, `+suggestionconfig` (sans argument).
- `+joinsettings` : textes, labels et options **copiés exactement de Gestion** (sans émojis), en gris : `## Paramètres d'arrivée`, 6 champs Serveur/MP, sélecteur de type (`Message de type normal`, `Message de type embed`, `Retour`), boutons `Sauvegarder`, `Serveur activé/désactivé`, `MP activé/désactivé` ; constructeur d'embed avec ses 12 options (`» Actualiser le sélecteur`, ..., `Copier un embed existant`) et embed gris par défaut. `+variables` reprend la liste des variables de Gestion.
- `+soutien` : copié exactement de Gestion (sans émojis), en gris : `## Paramètres du rôle soutien`, `Statut du soutien`, `Statut du tagrole`, `Rôle de status`, `Rôle de tag`, liste `**Messages acceptés**`, menu `Messages acceptés configurés`, boutons `Ajouter un message accepté` et `Tout supprimer`.
- `+honeypot` : copié exactement de Gestion (sans émojis), en gris : `## Paramètres du système de honeypot`, statut, salon piège, salon des logs, sanction (`Bannissement`, `Expulsion`, `Exclusion temporaire (24h)`), bouton `Réinitialiser les paramètres`, `Problème détecté` ; le log honeypot est gris avec le bouton dans le container.
- `+container` : copié exactement de Gestion (sans émojis), en gris : sélecteur `Sélectionnez une option` avec les 12 options Gestion, boutons `Valider`, `Retirer le dernier component`, `Annuler`, `Réinitialiser`, aperçu et contrôles dans un seul container gris.
- `+ghostping` : commande Gestion `+ghostping [add|remove|list|clear] [#salon]` en gris (les alias redondants `+ghostpingadd`, `+ghostpingremove`, `+ghostpingclear` ont été retirés).
- `+ticketconfig` (ou `+ticket` / `+tickets`) ouvre le **panneau de configuration complet des tickets de Gestion** (copié et passé en gris, sans émojis) : `## Paramètres des tickets`, salon du panel, mode du message (automatique, message existant, container personnalisé), type (boutons ou sélecteur), mode claim, rôles requis/interdits, options, page de réglages (`Autoclaim`, `Fermer au départ`, `Bouton Claim`, `Bouton Close`, `Transcript MP`, `Notation`, `Autoriser les liens`, `Autoriser le spam`, `Suppression automatique des tickets fermés`, placeholder, catégorie par défaut) et éditeur de container. Il s'ouvre aussi depuis Configuration > Tickets > Configurer.
- `+ticketpanel` envoie le panneau gris avec les options configurées (sélecteur ou boutons) ; `+ticketclose`, `+ticketadd`, `+ticketremove`, `+ticketclaim`, `+ticketrename`, `+tickettranscript` et `+ticketlist` utilisent le système de tickets Gestion (mêmes réglages, mêmes tickets). Les commandes préfixe `+claim`, `+unclaim`, `+close`, `+reopen`, `+rename`, `+transcript`, `+stars`, `+ticketadd` et `+ticketremove` fonctionnent aussi dans un ticket. `+verifypanel` a un bouton vert Se vérifier ; les suggestions ont Pour (vert) et Contre (rouge).
- Aucun émoji dans les textes, boutons ou menus. Les statuts sont écrits en toutes lettres (`Activé`, `Désactivé`).
- Le bot ne réagit qu'au préfixe actif : `+prefix .` change le préfixe uniquement sur le serveur concerné, et `+prefix reset` rétablit le préfixe par défaut.

## Fichiers principaux

- `events/messageCreate.js` : automod → système de tickets Gestion (messages, `+ticket`/`+tickets`, commandes de ticket) → commandes préfixe → répondeur automatique / AFK → sticky.
- `events/interactionCreate.js` : aide (`hlp_`), panneaux (`pnl_`), configuration des tickets (`tkb_`), tickets (`tk_`), vérification (`verify_`), suggestions (`sgt_`), puis interactions du constructeur de container.
- `src/ticketdata.js`, `src/ticketrun.js`, `src/tickets.js` : système de tickets complet copié de Gestion (données, exécution, panneau), en gris et sans émojis.
- `events/ready.js` : démarrage du soutien, des invitations et restauration des bannissements temporaires.
- `src/prefix.js` : chargement du registre des 170 commandes et dispatch préfixe.
- `src/cmds/*.js` : les 7 modules de commandes.
- `src/help.js` : centre d'aide compact avec sélecteur de catégories sur chaque vue.
- `src/panel.js` : panneau de gestion compact avec sélecteurs de catégories et de modules sur chaque vue.
