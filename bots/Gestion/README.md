# Bot Gestion (NexStudio)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Message Content Intent, Server Members Intent et Presence Intent.
Permissions du bot : voir les salons, envoyer des messages, intégrer des liens, joindre des fichiers, gérer les messages, gérer les rôles, gérer les salons, expulser/bannir/exclure temporairement des membres, déplacer et rendre sourd des membres en vocal.
Le rôle du bot doit être placé au-dessus des rôles à attribuer.

## Commandes slash (38 commandes)

- **Informations (17)** : `/help`, `/onepage`, `/ping`, `/botinfo`, `/uptime`, `/serverinfo`, `/membercount`, `/userinfo`, `/avatar`, `/banner`, `/roleinfo`, `/channelinfo`, `/roles`, `/emojis`, `/boosters`, `/inviteinfo`, `/botinvite`.
- **Utilitaires (6)** : `/joinsettings`, `/soutien`, `/honeypot`, `/container`, `/ghostping`, `/variables`.
- **Protection du serveur (7)** : `/anti` (état des protections), `/antilink`, `/antiinvite`, `/antispam`, `/anticaps`, `/antimention`, `/badwords`.
- **Fun (8)** : `/coinflip`, `/dice`, `/8ball`, `/love`, `/rate`, `/joke`, `/rps`, `/quote`.

**Gestion des Giveaway (préfixe uniquement, pas de slash)** : `+giveaway` ouvre le panel Settings Giveaway (salon, prix, titre, description, réaction, durée, gagnants, rôle requis, lanceur, gagnant imposé, lancement) ; `+giveaway <durée> <gagnants> <lot>` lance directement ; `+end`, `+pause`, `+unpause`, `+reroll`, `+list`.

Les catégories Modération, Messages et Utilitaires ont été retirées : seules `/container` (Gestion des Embeds) et `/honeypot` (Utilitaires) sont conservées.

Toutes les réponses utilisent des containers Discord (Components V2). `/help` permet de lister les commandes par catégorie ou d'afficher l'aide d'une commande.

## Commandes avec préfixe (« + » par défaut, modifiable dans Buyer/<numero>/config.js)

Toutes les commandes slash existent aussi avec le préfixe (ex. `+ban @membre raison`, `+mute @membre 10m spam`, `+clear 20`, `+calc 2+2`). Les arguments se donnent dans l'ordre affiché par `+help` ; en cas d'oubli le bot répond avec l'utilisation. `+help` liste les commandes par catégorie (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Gestion des salons, Utilitaires, Gestion des tickets, Protection du serveur, Gestion des Giveaway, Fun).

- `+prison` : panneau Paramètres du système de prison (statut, MP aux prisonniers, salon de prison, rôle prisonnier, logs, synchroniser / désynchroniser le rôle) — catégorie Gestion Serveur
- `+jail <@membre>` / `+unjail <@membre>` : emprisonne (le membre ne voit que le salon de prison, MP avec image) / libère — catégorie Modération
- `+ticket` : panneau Paramètres des tickets ; dans un ticket : `+claim`, `+unclaim`, `+close`, `+reopen`, `+rename`, `+transcript`, `+ticketadd`, `+ticketremove`, `+stars`

- `+onepage` : affiche toutes les commandes du bot sur une seule page (commandes slash, giveaway et tickets)
- `+help` : liste des commandes par catégories (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Protection du serveur)
- `+container` : constructeur de container (sections, boutons lien, séparateurs, textes, images, couleur, spoiler, copie d'un container)
- `+soutien` : rôle de statut (un message accepté dans le statut Discord) et rôle de tag (tag du serveur porté)
- `+joinsettings` : message de bienvenue normal ou embed, message en MP, suppression automatique
- `+ghostping` : mention temporaire des nouveaux membres dans des salons choisis
- `+anti` : état des protections du serveur (antilink, antiinvite, antispam, anticaps, antimention, badwords)
- `+honeypot` : salon piège avec sanction automatique
- `+warn`, `+warnings`, `+unwarn`, `+clearwarnings` : gestion des avertissements d'un membre (voir ci-dessous)
- `+giveaway <durée> <gagnants> <lot>` : lance un giveaway (bouton Participer) ; `+end`, `+pause`, `+unpause`, `+reroll` prennent l'ID du giveaway ou de son message ; `+list` liste les giveaways en cours
- `+variables` : variables utilisables dans les messages de bienvenue

Le propriétaire du bot et les administrateurs du serveur peuvent utiliser les commandes (`/joinsettings`, `/soutien`, `/honeypot`, `/container`, `/ghostping`, etc.). Les réglages sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
La version de discord.js du manager doit être au moins 14.28.1 (formulaires avec envoi de fichier et boutons radio).


## Modération, antiraid et logs (décembre 2026)

- Modération (catégorie Modération) : `ban`, `unban`, `kick`, `mute`, `unmute`, `muterole`, `clear`, `slowmode`, `lock`, `unlock`, `hide`, `unhide`, `renew`, `massiverole`, `emoji`, `jail`, `unjail`.
- Avertissements (préfixe uniquement) : `+warn <@membre> [raison]` ajoute un avertissement (MP au membre + log de modération), `+warnings <@membre>` liste ses avertissements numérotés, `+unwarn <@membre> <numéro>` en retire un et `+clearwarnings <@membre>` les supprime tous. Les avertissements sont enregistrés par serveur dans `data/guilds.json` (clé `warns`).
- Protection du serveur : `secur`, `antibot`, `antiadmin`, `antiban`, `antichannel`, `antirole`, `antiupdate`, `antidown`, `antieveryone`, `antiwebhook`, `antilink`, `punition`, `server`, `bypass`.
- Logs : `modlog`, `messagelog`, `raidlog`, `boostlog`, `ticketlog`, `embedlog`, `setalerte`, `setsuggest`, `presetlogs`.
- Le bot doit avoir « Voir les logs du serveur » pour que l'antiraid retrouve l'auteur des actions, et les intents GuildModeration et GuildWebhooks (déjà dans product.json).

## Permissions (décembre 2026)

- Catégorie Permission : `setperm`, `delperm`, `change`, `unchange`, `resetperm`, `public`, `block`, `noperm`, `configperm`, `perm`, `helpall`.
- Niveaux Public, Perm1 à Perm9. Une commande sans niveau garde ses permissions Discord ; dès qu'on lui donne un niveau (`+change <commande> <niveau>`) ou un accès spécifique, le niveau remplace ces permissions.

## Gestion des vocals (décembre 2026)

- Catégorie Gestion des vocals : `antijoinvoc`, `blvoc`, `bring`, `bringcc`, `cleanup`, `find`, `joinvoc`, `rolemove`, `unvoicedeaf`, `unvoicemute`, `voicedeaf`, `voicekick`, `voicemove`, `voicemute`, `voiceroles`, `wakeup`.
- Nécessite l'intent GuildVoiceStates (déjà dans product.json). `voiceunmute` est remplacé par `unvoicemute`.
- Discord limite à 100 commandes slash : le bot en enregistre 96, il reste donc 4 places.

## Vocaux temporaires (décembre 2026)

- `+tempvoice` (catégorie Gestion des vocals) : panneau de configuration (catégorie, salon source, nom, limite, toggles, rôles requis / interdits, catégorie de secours, activation des commandes `+pv`).
- Quand un membre rejoint le salon source, le bot crée son salon vocal et l'y déplace ; le salon est supprimé dès que plus personne n'est dedans.
- `+pv <action>` : gérer son salon (rename, set, open, private, add, del, kick, mute, unmute, deaf, undeaf, kickall, muteall, unmuteall, deafall, undeafall, invite, limit, close, transfer).
- Le bot enregistre maintenant 98 commandes slash (limite Discord : 100).
