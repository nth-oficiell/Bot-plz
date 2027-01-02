# Bot Gestion (Glow Bots)

Bot Discord **100 % préfixe** : toutes les commandes s'utilisent avec le préfixe (`+` par défaut, modifiable avec `prefix` dans `Buyer/<numero>/config.js`). La seule commande slash est `/mybot` (informations du bot et temps restant de l'abonnement).

Au démarrage, le manager n'enregistre que `/mybot` en slash : les anciennes commandes slash enregistrées par une version précédente sont supprimées automatiquement. Toutes les réponses utilisent des containers Discord (Components V2).

`+help` ouvre le menu d'aide par catégories et `+onepage` affiche toutes les commandes sur une seule page. Les arguments se donnent dans l'ordre affiché par `+help` (ex. `+ban @membre raison`) ; en cas d'oubli, le bot répond avec l'utilisation.

## Prérequis

- Intents privilégiés à activer sur le Developer Portal du bot : **Message Content Intent**, **Server Members Intent** et **Presence Intent** (déjà déclarés dans `product.json` avec `GuildModeration`, `GuildWebhooks` et `GuildVoiceStates`).
- Permissions du bot : voir les salons, envoyer des messages, intégrer des liens, joindre des fichiers, gérer les messages, gérer les rôles, gérer les salons, expulser/bannir/exclure temporairement des membres, déplacer et rendre sourd des membres en vocal.
- Le rôle du bot doit être placé au-dessus des rôles à attribuer.
- discord.js du manager : au moins 14.28.1.

## Commandes (145 en préfixe + `/mybot` en slash)

### Informations (18)
`+help`, `+onepage`, `+search`, `+ping`, `+botinfo`, `+uptime`, `+serverinfo`, `+membercount`, `+userinfo`, `+avatar`, `+banner`, `+roleinfo`, `+channelinfo`, `+roles`, `+emojis`, `+boosters`, `+inviteinfo`, `+botinvite`.
Commande slash : `/mybot` (nom du bot, numéro, abonnement et temps restant, bouton **Inviter**).

### Tout régler d'un coup
- `+setupall` (administrateurs) : tu donnes le nom du serveur et tu dis si tes salons sont déjà faits. Le bot retrouve tes salons, catégories et rôles d'après leurs noms, montre son plan, puis règle les tickets, les logs, la bienvenue et les départs, compteurs, les vocaux temporaires, les niveaux, les classements et les panneaux. Il crée ce qui manque.
- Si une IA est réglée dans le manager, elle aide à reconnaître les salons aux noms originaux et donne des conseils. Elle ne lit que les noms et descriptions des salons et les noms des rôles, jamais les messages, les membres ni les tickets ouverts. On peut dire non dans le formulaire. « Corriger un salon mal reconnu » passe avant l'IA.
- Ce qui est déjà réglé ne change pas, et on peut décocher ce qu'on ne veut pas ou choisir les rôles du staff. « Tout annuler » supprime ce qui a été créé et remet les anciens réglages, pendant une heure.
- Les protections qui sanctionnent ne sont jamais allumées toutes seules.

### Panneaux du serveur
- `+panneaux` ouvre les réglages des quatre panneaux : demande de déban (`+appel`), absences du staff (`+absences`), recrutement (`+recrutement`), rôles perso des boosters (`+roleperso`). Chaque page permet d'envoyer le panneau dans un salon et de changer son texte. `{serveur}` met le nom du serveur, que « Choisir le nom du serveur » remplace par celui que tu veux.
- « Créer la configuration » crée les salons du panneau (dans une catégorie « Panneaux »), le rôle « Absent » pour les absences, règle tout et envoie le panneau. Un second clic ne crée que ce qui manque.
- Demande de déban : le panneau peut être sur un autre serveur que celui des bans. Il faut « Bannir des membres » sur le serveur concerné pour le choisir et pour accepter une demande.
- Rôles perso : Discord ne donne pas le nombre de boosts d'un membre. Le bot compte les messages de boost du salon système ; le staff peut autoriser un membre à la main. Les dégradés et les icônes dépendent du niveau de boost du serveur.

### Alias et recherche de commande
- Chaque commande peut avoir des alias (ex. `+b` = `+ban`, `+purge` = `+clear`, `+avert` = `+warn`, `+gw` = `+giveaway`, `+fermer` = `+close`). Un alias est remplacé par le nom d'origine avant tous les contrôles : permissions (`+setperm`, `+block`...), cooldown, logs et blocages s'appliquent donc exactement comme pour la commande d'origine.
- `+search <commande>` affiche l'utilisation, la description, la catégorie, les alias et la permission requise (si définie) d'une commande. Il accepte un nom, un alias ou un mot-clé (`+search purge`, `+search b`, `+search avertir`). Sans correspondance exacte, il propose des commandes proches.
- Les alias se définissent dans `src/aliases.js` (objet `ALIASES`, commande -> liste d'alias). Un alias qui porte le même nom qu'une vraie commande, ou déjà pris par une autre, est ignoré automatiquement.

### Utilitaires (8)
`+joinsettings` (message de bienvenue normal ou embed, MP, suppression automatique), `+soutien` (rôles de statut et de tag du serveur), `+honeypot` (salon piège avec sanction automatique), `+compteur panel` (salons renommés avec des compteurs, rafraîchis toutes les 7 minutes ; permission « Gérer les salons »), `+container` (constructeur de containers : sections, boutons lien, séparateurs, textes, images, couleur, spoiler, copie), `+ghostping` (mention temporaire des nouveaux membres), `+variables` (variables utilisables dans les messages de bienvenue), `+say [#salon] <message>` (envoie un message du bot ; permission « Gérer les messages »).

### Owner et Buyer (9)
- `+owner` ou `+owners` : liste les owners du bot.
- `+owner add @membre` : ajoute un owner (accès total). `+owner remove @membre` : retire un owner ajouté. `+owner clear` : retire tous les owners ajoutés. `+owner help` : aide.
- L'owner principal est celui configuré par le manager (`ownerId` dans `config.js`) : il ne peut pas être retiré. Les owners ajoutés sont enregistrés dans `data/owners.json`.
- `+buyer` ou `+buyers` : liste les buyers (owners et buyers).
- `+buyeradd @membre [note]` : ajoute un buyer ou met à jour sa note (owners seulement).
- `+buyerremove @membre` : retire un buyer (owners seulement).
- `+buyerinfo @membre` : informations d'un buyer (owners et buyers).
- `+buyerclear confirmer` : retire tous les buyers (owners seulement).
- Les buyers sont enregistrés dans `data/buyers.json`.

Les owners et les buyers ont accès à toutes les commandes, panneaux, protections, tickets, vocaux, modération et réglages de permissions comme un owner du bot. Seule la gestion des owners et des buyers (`+owner...`, `+buyeradd`, `+buyerremove`, `+buyerclear`) reste réservée aux owners ; un buyer ne peut pas gérer les owners ni les buyers. Un membre avec la permission Discord **Administrateur** garde aussi accès aux commandes et panneaux d'administration.

### Owner (20, réservé aux owners et buyers)
`+blacklist <@user/ID/list/clear> [raison]`, `+blacklistinfo`, `+editblacklist`, `+unblacklist`, `+blacklistlove`, `+blpic`, `+blplainte`, `+blreport`, `+blsticker`, `+cmd <log/top>`, `+cooldown`, `+default <ban/clear/mute>`, `+leave <ID>`, `+maincolor`, `+mainprefix`, `+prefix`, `+dm`, `+permdesac`, `+serverlist`, `+settings`.
La blacklist est globale : l'utilisateur est banni de tous les serveurs du bot, re-banni s'il revient et sur tout nouveau serveur (données dans `data/global.json`). Quand le bot est ajouté à un serveur, l'owner principal reçoit un MP « Nouveau serveur » (rejoindre, support, quitter).

### Configuration (16, réservé aux owners et buyers)
`+activity`, `+botconfig` (Profile Builder), `+botname <nom>`, `+clearactivity`, `+color`, `+compet`, `+dnd`, `+helptype`, `+idle`, `+invisible`, `+listen`, `+online`, `+playto`, `+set <name/pic/banner/bio> <valeur> [serveur]`, `+stream`, `+watch`.
- `+botname <nom>` change le nom du bot affiché dans le help et les pieds de page ; `+botname default` remet « Glow Bots ».

### Gestion des tickets (12)
`+ticket` ouvre le panneau Paramètres des tickets (options, panel, catégories, logs). Dans un ticket : `+claim`, `+unclaim`, `+close [motif]`, `+reopen`, `+rename <nom>`, `+transcript`, `+ticketadd <@membre>`, `+ticketremove <@membre>`, `+stars <@staff>`. N'importe où : `+ticketlist` (tickets ouverts, ceux qui attendent une réponse d'abord) et `+ticketstats [7/30/90]` (délais, motifs, staff).
- Chaque type de ticket peut poser jusqu'à 4 questions avant l'ouverture (onglet « Questions »). Les réponses s'affichent en haut du ticket. `(numero)` dans le nom du salon donne 0001, 0002…
- Menu « Gérer » dans chaque ticket, pour l'équipe : réponse toute faite, « C'est réglé ? », renommer, ajouter ou retirer un membre, changer de type (catégorie et accès suivent), copie.
- « Fonctionnement » règle aussi : nombre de tickets ouverts par membre, réponses toutes faites, MP au membre quand on lui répond, relance d'un membre qui ne répond plus, puis fermeture automatique (éteinte par défaut).

### Prison (3)
`+prison` : panneau Paramètres du système de prison (statut, MP aux prisonniers, salon de prison, rôle prisonnier, logs, synchroniser / désynchroniser le rôle). `+jail <@membre>` emprisonne un membre (il ne voit plus que le salon de prison, MP avec image), `+unjail <@membre>` le libère.

### Modération (24)
`+ban`, `+tempban`, `+softban`, `+unban`, `+kick`, `+nick`, `+muterole`, `+mute`, `+unmute`, `+lock`, `+unlock`, `+hide`, `+unhide`, `+renew`, `+slowmode`, `+clear`, `+purgeuser`, `+snipe`, `+massiverole`, `+emoji`, `+warn`, `+warnings`, `+unwarn`, `+clearwarnings`.
- Avertissements : `+warn <@membre> [raison]` ajoute un avertissement (MP au membre + log de modération), `+warnings <@membre>` liste ses avertissements numérotés, `+unwarn <@membre> <numéro>` en retire un et `+clearwarnings <@membre>` les supprime tous. Enregistrés par serveur dans `data/guilds.json` (clé `warns`).
- Sanctions automatiques : `+warnsanction add 3 mute 1h`, `+warnsanction add 5 kick`, `+warnsanction remove 3`, `+warnsanction on/off`. Quand un membre atteint ce nombre d'avertissements, la sanction est donnée toute seule. Réglé par serveur, aussi depuis le panel web.
- `+tempban <@membre> <durée> [raison]` bannit temporairement (1 minute à 24 jours, ex. `10m`, `2h`, `1j`) et débannit automatiquement à la fin ; les bannissements en cours sont restaurés au redémarrage (`data/guilds.json`, clé `tempbans`). `+softban <@membre> [raison]` bannit puis débannit immédiatement pour supprimer les messages des 7 derniers jours.
- `+nick <@membre> <pseudo> [raison]` change le pseudo d'un membre (permission « Gérer les pseudos »). `+purgeuser <@membre> [nombre]` supprime les messages d'un membre dans le salon (1 à 100, défaut : 50). `+snipe [nombre]` affiche les derniers messages supprimés du salon (5 par défaut, 10 maximum, conservés en mémoire).

### Protection du serveur
`+antiscam`, `+filtre`, `+captcha`, `+lockdown`, `+raidmode`.
Les autres protections (anti-nuke, antilink, punition, whitelist, verrouillage, âge des comptes) sont dans le bot Shield (`&secur`). Les anciennes commandes le disent.

### Rôles protégés (2)
`+protectrole @rôle` (ou `add @rôle`, `remove @rôle`, `list`, `clear`) protège un rôle : dès qu'un membre qui n'est pas dans la whitelist reçoit ce rôle, le bot le lui retire tout de suite. `+wl add @membre`, `+wl remove @membre`, `+wl list`, `+wl clear` gèrent la whitelist. Le propriétaire du serveur et les owners du bot peuvent toujours garder les rôles protégés. Il faut la permission « Gérer les rôles » pour ces commandes, et le rôle du bot doit être au-dessus du rôle protégé.

### Logs (9)
`+modlog`, `+messagelog`, `+raidlog`, `+boostlog`, `+ticketlog`, `+embedlog`, `+setalerte`, `+setsuggest`, `+presetlogs`.

### Permission (12)
`+perm`, `+helpall`, `+block`, `+public`, `+setperm`, `+delperm`, `+change`, `+unchange`, `+permbots` (perms des autres bots), `+permmode`, `+resetperm`, `+noperm`, `+configperm`.
Niveaux Public, Perm1 à Perm9. Une commande sans niveau garde ses permissions Discord ; dès qu'on lui donne un niveau (`+change <commande> <niveau>`) ou un accès spécifique, le niveau remplace ces permissions.
- `+permmode discord` (par défaut) : les permissions Discord décident (les niveaux setup définis restent appliqués aux commandes concernées).
- `+permmode setup` : seules les permissions setup comptent ; les permissions Discord (Administrateur, Gérer les rôles…) ne donnent plus accès aux commandes. Une commande sans niveau demande au moins Perm 1, sauf les commandes publiques.

### Gestion des vocals (18)
`+voicemute`, `+unvoicemute`, `+voicedeaf`, `+unvoicedeaf`, `+voicekick`, `+voicemove`, `+bring`, `+bringcc`, `+rolemove`, `+cleanup`, `+find`, `+joinvoc`, `+wakeup`, `+antijoinvoc`, `+blvoc`, `+voiceroles`, `+tempvoice`, `+pv`.
- `+tempvoice` : panneau de configuration des vocaux temporaires (catégorie, salon source, nom, limite, toggles, rôles requis / interdits, catégorie de secours, activation des commandes `+pv`). Quand un membre rejoint le salon source, le bot crée son salon vocal et l'y déplace ; le salon est supprimé dès que plus personne n'est dedans.
- `+pv <action>` : gérer son salon (`rename`, `set`, `open`, `private`, `add`, `del`, `kick`, `mute`, `unmute`, `deaf`, `undeaf`, `kickall`, `muteall`, `unmuteall`, `deafall`, `undeafall`, `invite`, `limit`, `close`, `transfer`).

### Gestion des Giveaway (6)
`+giveaway` ouvre le panneau des giveaways (création avec conditions, image, chances par rôle, et gestion de ceux en cours) ; `+giveaway <durée> <gagnants> <lot>` lance directement un giveaway (bouton Participer). `+end`, `+pause`, `+unpause`, `+reroll` prennent l'ID du giveaway ou de son message ; `+list` liste les giveaways en cours.

### Fun (11)
`+coinflip`, `+dice`, `+8ball`, `+love`, `+rate`, `+joke`, `+rps`, `+quote`, `+dog <@membre>` (renomme la personne en « pseudo ( 🐕‍🦺 de <ton pseudo> ) »), `+undog <@membre>` (remet son pseudo d'avant), `+dogrole <add/remove/clear/list> [@rôle]` (choisit les rôles qui peuvent utiliser `+dog` et `+undog`).
- `+dog @membre` renomme le membre en `Paul ( 🐕‍🦺 de aymane )` (son pseudo, puis le tien) ; `+undog @membre` remet le pseudo d'avant (ou le retire s'il n'y en avait pas). Seuls les rôles ajoutés avec `+dogrole` (et les administrateurs) peuvent les utiliser. Le bot doit avoir la permission « Gérer les pseudos ». Réponses en containers sans couleur avec les emojis du bot.
- 36 nouveaux emojis perso du bot : chien 🐕‍🦺, patte 🐾, os 🦴, cœur ❤️, feu 🔥, étoile ⭐, étincelles ✨, couronne 👑, gemme 💎, horloge ⏰, calendrier 📅, musique 🎵, manette 🎮, épées ⚔️, fleur 🌸, soleil ☀️, lune 🌙, café ☕, fusée 🚀, clé 🔑, fantôme 👻, robot 🤖, crâne 💀, éclair ⚡, nuage ☁️, épingle 📌, dossier 📁, graphique 📊, puzzle 🧩, gâteau 🎂, trèfle 🍀, arc-en-ciel 🌈, feuille 🍃, trophée 🏆, pouce 👍, œil 👁️. Ils remplacent automatiquement ces emojis dans les messages du bot.

## Données

- Les réglages par serveur sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
- Les owners ajoutés sont dans `data/owners.json` et les buyers dans `data/buyers.json` (à conserver lors d'une mise à jour).

### Traqueur d’invitations (8)
`+addinvites`, `+clearinvites`, `+invited`, `+inviter`, `+invites`, `+lockinvite`, `+removeinvite`, `+topinvites`. Nécessite la permission « Gérer le serveur » pour le bot.

## Niveaux

Système d'XP par serveur (repris de Gestion V4) : les membres gagnent de l'XP en parlant, montent de niveau et peuvent recevoir des rôles.
`+rank`, `+leaderboard`, `+levels [on|off]`, `+levelchannel`, `+levelmessage`, `+levelreward`, `+levelstack`, `+noxp`, `+xprate`, `+setlevel`, `+addxp`, `+resetxp`. Aussi réglable depuis le panel web (« Réglages » à côté du serveur).
