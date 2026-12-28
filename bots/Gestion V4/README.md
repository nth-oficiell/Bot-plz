# Bot Gestion V4 (Glow Bots)

Bot Discord **public 100 % préfixe** (aucune commande slash) avec **272 commandes** de gestion, de modération, de protection et de configuration. Préfixe par défaut : `+`, modifiable **par serveur** avec `+prefix` (permission Gérer le serveur ou Administrateur).

Interface : **containers Components V2** avec titre `##`, séparateurs, **sélecteurs**, texte court, boutons colorés et pied de page `-# © Glow Bots`, dans le style pro du bot Gestion. **Aucune couleur de barre**, sauf celle choisie par le client : messages généraux, logs, aide, panneau de configuration, panneaux `joinsettings`, `soutien`, `honeypot`, `container`, `tickets`, `protection`, `permissions`, `vocaux temporaires`, `prison`, `compteurs`, `giveaway` et embeds. Tous les sélecteurs et boutons sont placés **dans** le container. Aucun émoji.

## Démarrage

- Intents privilégiés à activer sur le Developer Portal : **Message Content Intent**, **Server Members Intent**, **Presence Intent**.
- Le fichier `config.js` est généré automatiquement par le manager dans `Buyer/<numéro>/config.js` (`prefix`, `token`, `intents`, `partials`). `ownerId` n'est pas utilisé pour les permissions.
- Les réglages des serveurs sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
- Le rôle du bot doit être placé au-dessus des rôles à attribuer.
- Toutes les réponses utilisent des **containers Discord (Components V2)** sans couleur avec pied `© Glow Bots`.

## Préfixe et permissions Discord

- Bot public : pas de commande `+owner`, `+buyer`, `+maintenance` ni `+backup`.
- `+prefix` : afficher le préfixe du serveur et le préfixe par défaut.
- `+prefix <nouveau>` : changer le préfixe du serveur actuel (1 à 5 caractères, sans espace).
- `+prefix reset` : revenir au préfixe par défaut de `config.js` pour ce serveur.
- Mentionner le bot fonctionne aussi comme préfixe : `@Bot help`.
- Toutes les configurations sont **par serveur** (`data/guilds.json`), il n'y a plus de préfixe global.
- **Tout est par serveur** (`data/guilds.json`) : permissions (`+setperm`, `+change`, `+setcmd`, `+block`, `+public`, `+noperm`, `+configperm`), logs, protection antiraid, vocaux temporaires, prison, compteurs, giveaways, préfixe et modules. Aucun contournement owner/buyer global : seules les permissions Discord, les rôles de modération (`+modroleadd`) et les niveaux configurés sur chaque serveur comptent. Le propriétaire du serveur et les Administrateurs peuvent gérer les permissions de leur serveur.
- `prefix` : permission Gérer le serveur ou Administrateur.

## Les 272 commandes préfixe

### Général (38)
`permissions`, `admins`, `botlist`, `newmembers`, `newaccounts`, `joinpos`, `snowflake`, `color`, `serverbanner`, `voicecount`, `serverinvites`, `webhooks`, `auditlog`, `help`, `ping`, `botinfo`, `serverinfo`, `userinfo`, `avatar`, `banner`, `roleinfo`, `channelinfo`, `roles`, `emojis`, `inviteinfo`, `botinvite`, `finduser`, `channels`, `pins`, `search`, `membercount`, `boosters`, `support`, `servericon`, `roleicon`, `membersrole`, `enlarge`, `onepage`.

### Configuration (25)
`compteur`, `config`, `prefix`, `setlogs`, `autorole`, `modrole`, `modroleadd`, `modroleremove`, `modroleclear`, `setmuterole`, `setleave`, `automod`, `automodseuils`, `automodexempt`, `badwords`, `badwordadd`, `badwordremove`, `badwordclear`, `joinsettings`, `soutien`, `honeypot`, `container`, `ghostping`, `variables`, `testwelcome`.

### Fonctionnalités (25)
`ticketpanel`, `ticketconfig`, `ticketlist`, `verify`, `verifyrole`, `verifypanel`, `reactionrole`, `reactionroleadd`, `reactionroleremove`, `reactionroleclear`, `autoresponder`, `autoresponderadd`, `autoresponderremove`, `autoresponderclear`, `sticky`, `stickyadd`, `stickyremove`, `suggestionconfig`, `suggestion`, `suggestionaccept`, `suggestionrefuse`, `suggestionlist`, `invitesconfig`, `invitesleaderboard`, `invitesstats`.

### Niveaux (12)
`rank`, `leaderboard`, `levels`, `levelchannel`, `levelmessage`, `levelreward`, `levelstack`, `noxp`, `xprate`, `setlevel`, `addxp`, `resetxp`.
XP par message, réglé serveur par serveur : activation, XP gagné et délai, salon et message d'annonce, rôles gagnés par niveau, salons et rôles sans XP. Aussi réglable depuis le panel web (bouton « Réglages » à côté de chaque serveur du bot).

### Modération (49)
`massban`, `dehoist`, `rolehumans`, `rolebots`, `modnote`, `modnotes`, `ban`, `tempban`, `softban`, `unban`, `kick`, `mute`, `unmute`, `warn`, `warnsanction`, `warnings`, `unwarn`, `clearwarnings`, `modlogs`, `banlist`, `mutedlist`, `clear`, `purge`, `purgeuser`, `purgecontains`, `slowmode`, `lock`, `unlock`, `lockall`, `unlockall`, `hide`, `unhide`, `nuke`, `addrole`, `removerole`, `voicekick`, `voicemove`, `voicemute`, `voiceunmute`, `deafen`, `undeafen`, `nick`, `resetnick`, `muterole`, `massiverole`, `snipe`, `editsnipe`, `prison`, `jail`, `unjail`.

### Salons et rôles (33)
Commandes publiques reprises de Gestion classic, limitées aux permissions Discord de chaque serveur (aucun contournement owner/buyer) : `topic`, `renamechannel`, `createchannel`, `deletechannel`, `clonechannel`, `hideall`, `unhideall`, `lockreact`, `unlockreact`, `permpic`, `unpermpic`, `permpicall`, `unpermpicall`, `modchannel`, `norenew`, `piconly`, `sync`, `autothread`, `threadmessage`, `antiaddrole`, `antibanrole`, `antidelrole`, `noderank`, `roleboosters`, `autoroles`, `createrole`, `deleterole`, `editrole`, `nickrole`, `limitrole`, `rolesave`, `temprole`, `untemprole`.

### Protection (14)
`antiadmin`, `antiban`, `antibot`, `antidown`, `antieveryone`, `antiupdate`, `antiwebhook`, `antichannel`, `antirole`, `antilink`, `secur`, `punition`, `server`, `bypass`.

### Logs (9)
`modlog`, `messagelog`, `raidlog`, `boostlog`, `ticketlog`, `embedlog`, `setalerte`, `setsuggest`, `presetlogs`.

### Permission (12)
`perm`, `helpall`, `block`, `public`, `setperm`, `delperm`, `change`, `setcmd`, `unchange`, `permbots` (perms des autres bots), `resetperm`, `noperm`, `configperm`.

### Vocal (12)
`bring`, `bringcc`, `rolemove`, `cleanup`, `find`, `joinvoc`, `wakeup`, `antijoinvoc`, `blvoc`, `voiceroles`, `tempvoice`, `pv`.

### Giveaway (6)
`giveaway`, `end`, `pause`, `unpause`, `reroll`, `list`.

### Messages (7)
`editmsg`, `react`, `pin`, `unpin`, `say`, `embed`, `poll`.

### Utilitaires (13)
`calc`, `timestamp`, `remind`, `reminders`, `choose`, `afk`, `password`, `firstmessage`, `clearafk`, `clearemojis`, `create`, `delete`, `emojirename`, `editsticker`.

### Fun (8)
`coinflip`, `dice`, `8ball`, `love`, `rate`, `joke`, `rps`, `quote`.

## Panneaux style autres bots

- `+help` : container gris compact style Gestion : titre, liste des 13 catégories, sélecteur **Choisir une catégorie** (Accueil + catégories avec description courte) et pied `-# © Glow Bots`. Chaque catégorie s'affiche en liste compacte `• \`+commande usage\`` + `└ description courte` (45 caractères max), avec le même sélecteur pour changer de catégorie. `+help <commande>` ouvre une fiche courte avec le sélecteur.
- `+embed` seul ouvre le **constructeur d'embed** (comme `+container`) : aperçu en direct, menu (titre, description, auteur, footer, thumbnail, image, couleur, timestamp, fields, texte au-dessus de l'embed, boutons liens, copier un embed existant), choix du salon puis `Envoyer`. Après une copie d'un message du bot, `Remplacer le message copié` le modifie sur place. `+embed aide` affiche l'écriture rapide.
- `+embed Titre | Texte | options` : options dans n'importe quel ordre, séparées par `|` : couleur (`rouge`, `bleu`, `#5865F2`…), lien d'image ou image jointe, `mini:lien` (vignette à droite du titre), `pied:texte` ou `pied:off`, `bouton:Nom=lien` (5 max), `mention:@rôle`, `#salon`. Les retours à la ligne, les apostrophes et le markdown sont gardés ; `-` comme titre pour un embed sans titre ; `+embed` seul affiche l'aide. `+say` garde aussi les retours à la ligne.
- `+onepage` : affiche **toutes les commandes du bot sur une seule page** (container gris, une ligne par catégorie avec toutes les commandes).
- `+config` ouvre un **panneau gris compact** : titre Configuration, résumé en 5 lignes (préfixe, modules actifs, états principaux), **deux sélecteurs** (Catégorie : Accueil, Salons, Automatisation, Communauté ; puis modules du groupe) et pied `-# © Glow Bots`.
- Chaque module s'ouvre sur une vue courte : titre, état en quelques lignes (sans paragraphe de description), sélecteurs Catégorie + Module et un bouton coloré (Ouvrir, Activer en vert, Désactiver en rouge) ou un sélecteur d'options (Automod, Logs). La navigation passe par les sélecteurs, sans bouton Retour.
- 21 vues : Bienvenue, Départ, Soutien, Honeypot, Container, Ghostping, Automod, Seuils, Exemptions, Mots interdits, Logs, Répondeur, Sticky, Tickets, Vérification, Réactions, Suggestions, Invitations, Autorole, Modrole, Mute.
- Les commandes de configuration ouvrent directement leur panneau : `+config`, `+setlogs` (sans salon), `+automod`, `+automodseuils`, `+automodexempt`, `+badwords`, `+autorole`, `+modrole`, `+setmuterole` (sans rôle), `+setleave` (sans salon), `+ghostping`, `+soutien`, `+honeypot`, `+container`, `+joinsettings`, `+ticketconfig`, `+verify`, `+invitesconfig`, `+suggestionconfig` (sans argument).
- `+joinsettings` : textes, labels et options **copiés exactement de Gestion** (sans émojis), en gris : `## Paramètres d'arrivée`, 6 champs Serveur/MP, sélecteur de type (`Message de type normal`, `Message de type embed`, `Retour`), boutons `Sauvegarder`, `Serveur activé/désactivé`, `MP activé/désactivé` ; constructeur d'embed avec ses 12 options (`» Actualiser le sélecteur`, ..., `Copier un embed existant`) et embed sans couleur par défaut. `+variables` reprend la liste des variables de Gestion.
- `+soutien` : copié exactement de Gestion (sans émojis), en gris : `## Paramètres du rôle soutien`, `Statut du soutien`, `Statut du tagrole`, `Rôle de status`, `Rôle de tag`, liste `**Messages acceptés**`, menu `Messages acceptés configurés`, boutons `Ajouter un message accepté` et `Tout supprimer`.
- `+honeypot` : copié exactement de Gestion (sans émojis), en gris : `## Paramètres du système de honeypot`, statut, salon piège, salon des logs, sanction (`Bannissement`, `Expulsion`, `Exclusion temporaire (24h)`), bouton `Réinitialiser les paramètres`, `Problème détecté` ; le log honeypot est gris avec le bouton dans le container.
- `+container` : copié exactement de Gestion (sans émojis), en gris : sélecteur `Sélectionnez une option` avec les 12 options Gestion, boutons `Valider`, `Retirer le dernier component`, `Annuler`, `Réinitialiser`, aperçu et contrôles dans un seul container gris.
- `+ghostping` : commande Gestion `+ghostping [add|remove|list|clear] [#salon]` en gris (les alias redondants `+ghostpingadd`, `+ghostpingremove`, `+ghostpingclear` ont été retirés).
- `+ticketconfig` (ou `+ticket` / `+tickets`) ouvre le **panneau de configuration complet des tickets de Gestion** (copié et passé en gris, sans émojis) : `## Paramètres des tickets`, salon du panel, mode du message (automatique, message existant, container personnalisé), type (boutons ou sélecteur), mode claim, rôles requis/interdits, options, page de réglages (`Autoclaim`, `Fermer au départ`, `Bouton Claim`, `Bouton Close`, `Transcript MP`, `Notation`, `Autoriser les liens`, `Autoriser le spam`, `Suppression automatique des tickets fermés`, placeholder, catégorie par défaut) et éditeur de container. Il s'ouvre aussi depuis Configuration > Tickets > Configurer.
- `+ticketpanel` envoie le panneau gris avec les options configurées (sélecteur ou boutons) ; `+ticketlist` liste les tickets ouverts. Les boutons du ticket et les alias préfixe `+claim`, `+unclaim`, `+close`, `+reopen`, `+rename`, `+transcript`, `+stars`, `+ticketadd` et `+ticketremove` fonctionnent dans un ticket. `+verifypanel` a un bouton vert Se vérifier ; les suggestions ont Pour (vert) et Contre (rouge).
- Panneaux et commandes ajoutés depuis Gestion, en containers sans couleur ni émoji avec pied `-# © Glow Bots` : `+secur` / `+punition` (protection antiraid), `+modlog` / `+presetlogs` (logs par type), `+perm` / `+helpall` / `+block` / `+public` / `+setperm` / `+change` (permissions et alias), `+tempvoice` / `+pv` (vocaux temporaires et `+antijoinvoc`, `+blvoc`, `+voiceroles`, `+bring`, `+cleanup`, `+wakeup`...), `+giveaway` (panneau et boutons), `+prison` / `+jail` / `+unjail`, `+compteur`, `+search`, `+membercount`, `+boosters` et les commandes `Fun`.
- Salons et rôles (repris de Gestion classic, bridés pour un bot public) : `+hideall`, `+unhideall`, `+lockreact`, `+unlockreact`, `+permpic`, `+unpermpic`, `+permpicall`, `+unpermpicall`, `+modchannel`, `+norenew`, `+piconly`, `+sync`, `+autothread`, `+threadmessage`, `+antiaddrole`, `+antibanrole`, `+antidelrole`, `+noderank`, `+roleboosters`, `+autoroles`, `+createrole`, `+deleterole`, `+editrole`, `+nickrole`, `+limitrole`, `+rolesave`, `+temprole`, `+untemprole`. Chaque commande exige la permission Discord correspondante (Gérer les salons, Gérer les rôles, Administrateur) ou un niveau configuré par `+change` ; aucune commande owner, buyer ou de configuration globale du bot n'est reprise. Les protections s'appliquent aux commandes existantes : `+antibanrole` bloque `+ban`, `+tempban` et `+softban`, `+norenew` bloque `+nuke` (alias `+renew`), `+antiaddrole` / `+antidelrole` bloquent `+addrole`, `+removerole`, `+massiverole`, `+rolehumans`, `+temprole` et `+untemprole`, `+noderank` garde ses rôles lors d'un derank antiraid et `+modchannel` limite les commandes de modération au salon choisi (le propriétaire du serveur n'est pas limité). Les salons `+piconly` suppriment les messages sans image, les salons `+autothread` créent un thread par message, `+rolesave`, `+nickrole` et `+roleboosters` agissent à l'arrivée, au départ, au changement de pseudo et au boost, et `+temprole` retire le rôle à la fin (vérification toutes les 15 secondes).
- Ménage du 23/12/2026 : les commandes en double ont été retirées, leurs anciens noms restent des alias et marchent toujours : `+renew` → `+nuke`, `+delrole` → `+removerole`, `+uptime` → `+ping`, `+emoji` / `+steal` → `+create`, `+unvoicemute` → `+voiceunmute`, `+voicedeaf` → `+deafen`, `+unvoicedeaf` → `+undeafen`. `+autoroleadd` / `+autoroleremove` / `+autoroleclear` sont remplacées par `+autoroles add|remove|clear`, et `+roleaddall` / `+roleremoveall` par `+massiverole add|remove`.
- Communauté (src/cmds/community.js, réglages par serveur) : `+anniv 14/03` (chaque membre enregistre son anniversaire, `+anniv del` pour le retirer), `+annivs` (prochains anniversaires), `+annivconfig #salon` / `role @rôle` / `message …` / `heure 9` (souhaite les anniversaires à l'heure choisie, heure de Paris, et donne un rôle pour la journée) ; `+starboard #salon` / `emoji ⭐` / `seuil 3` (reposte les messages qui atteignent le seuil de réactions, le compteur se met à jour) ; `+annonce add #salon jour 18:00 <texte>`, `semaine lundi 09:30`, `heure :15`, `+annonce list` / `del <n>` (10 messages programmés par serveur) ; `+youtube add <lien de chaîne> #salon [@rôle]` / `list` / `del <n>` (nouvelles vidéos annoncées, vérifié toutes les 10 minutes, 5 chaînes par serveur) ; `+bumprappel #salon [@rôle]` (détecte chaque `/bump` Disboard réussi et rappelle 2 h plus tard).
- Nouvelles commandes (src/cmds/extra.js) : infos serveur `+permissions`, `+admins`, `+botlist`, `+newmembers`, `+newaccounts`, `+joinpos`, `+snowflake`, `+color`, `+serverbanner`, `+voicecount`, `+serverinvites`, `+webhooks`, `+auditlog` ; salons `+topic`, `+renamechannel`, `+createchannel`, `+deletechannel`, `+clonechannel` ; messages `+editmsg`, `+react`, `+pin`, `+unpin` ; modération `+massban`, `+dehoist`, `+rolehumans`, `+rolebots`, `+modnote`, `+modnotes`.
- Utilitaires repris de Gestion classic : `+firstmessage`, `+clearafk [@membre|auto <on|off>]`, `+clearemojis <confirmer>`, `+create`, `+delete`, `+emojirename`, `+editsticker` (permissions Discord « Gérer les messages » ou « Gérer les expressions »).
- Non repris de Gestion classic (réservés au bot privé ou liés à son fonctionnement) : commandes owner/buyer et de configuration globale du bot (`+owner`, `+buyer`, `+blacklist`, `+botconfig`, `+set`, statuts...), `+modmail` / `+reply` / `+closemail`, `+rolemenu` et le traqueur d'invitations (`+addinvites`, `+invites`, `+topinvites`...). Gestion V4 garde ses propres commandes équivalentes : invitations (`+invitesconfig`, `+invitesleaderboard`, `+invitesstats`), rôles par réaction, vérification et suggestions.
- Alias de commandes : les alias de Gestion fonctionnent (`+b` → `+ban`, `+aide` → `+help`, `+cf` → `+coinflip`, `+fermer` → `+close`, `+reclamer` → `+claim`, `+up` → `+ping`, etc.) et respectent les permissions, blocages et niveaux de la commande d'origine.
- Aucun émoji dans les textes, boutons ou menus. Les statuts sont écrits en toutes lettres (`Activé`, `Désactivé`).
- Le bot ne réagit qu'au préfixe actif : `+prefix .` change le préfixe uniquement sur le serveur concerné, et `+prefix reset` rétablit le préfixe par défaut.

## Fichiers principaux

- `events/messageCreate.js` : antiraid → automod → salons et rôles (`piconly`, `autothread`) → système de tickets Gestion (messages, `+ticket`/`+tickets`, commandes et alias de ticket) → commandes préfixe → répondeur automatique / AFK → sticky.
- `events/interactionCreate.js` : aide (`hlp_`), panneaux (`pnl_`), tickets (`tkb_`, `tk_`), vérification (`verify_`), suggestions (`sgt_`), permissions (`pm_`), giveaway (`gw_`), antiraid (`ar_`), prison (`pr_`), vocaux temporaires (`tv_`), compteurs (`cpt_`), rôles (`er_`), puis interactions du constructeur de container.
- `events/` antiraid : `channelCreate/Delete/Update`, `roleCreate/Delete/Update`, `guildUpdate`, `guildBanAdd`, `webhooksUpdate`, `voiceStateUpdate`, `guildMemberAdd/Update`.
- `src/ticketdata.js`, `src/ticketrun.js`, `src/tickets.js` : système de tickets complet copié de Gestion (données, exécution, panneau), en gris et sans émojis.
- `src/antiraid.js`, `salonsroles.js`, `voice.js`, `tempvoice.js`, `giveaway.js`, `giveawaypanel.js`, `prison.js`, `compteur.js`, `permissions.js`, `permctx.js`, `aliases.js`, `logs.js` : modules Gestion adaptés à Gestion V4 (public, sans owner/buyer, containers gris sans émoji).
- `events/ready.js` : démarrage du soutien, des invitations, restauration des bannissements temporaires, giveaways, compteurs, nettoyage des vocaux temporaires et des rôles temporaires.
- `src/prefix.js` : chargement du registre des 265 commandes, résolution des alias, contrôle des permissions, salon de modération puis dispatch préfixe.
- `src/cmds/*.js` : les 13 modules de commandes.
- `src/help.js` : centre d'aide compact avec sélecteur de catégories sur chaque vue.
- `src/panel.js` : panneau de gestion compact avec sélecteurs de catégories et de modules sur chaque vue.

## Sanctions automatiques et rappels

- `+warnsanction` : sanction donnée automatiquement quand un membre atteint un nombre d'avertissements, réglée par serveur (`+warnsanction add 3 mute 1h`, `+warnsanction add 5 kick`, `+warnsanction remove 3`, `+warnsanction on/off`). Aussi réglable depuis le panel web (« Sanctions auto » à côté du serveur).
- `+remind <durée> <texte>` : les rappels sont enregistrés dans `data/reminders.json` et survivent à un redémarrage (30 jours max, 25 par membre). `+reminders` les liste, `+reminders del <numéro>` en supprime un.
- Les messages d'aide affichent le préfixe du serveur (`?warn` si le préfixe est `?`).
