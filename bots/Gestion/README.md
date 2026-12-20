# Bot Gestion (NexStudio)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Message Content Intent, Server Members Intent et Presence Intent.
Permissions du bot : voir les salons, envoyer des messages, intégrer des liens, joindre des fichiers, gérer les messages, gérer les rôles, gérer les salons, expulser/bannir/exclure temporairement des membres, déplacer et rendre sourd des membres en vocal.
Le rôle du bot doit être placé au-dessus des rôles à attribuer.

## Commandes (préfixe uniquement)

Bot Discord **100 % préfixe** : aucune commande slash n'est enregistrée. Lors d'une mise à jour, le manager efface les anciennes commandes slash du bot. Préfixe par défaut : `+`, modifiable dans `Buyer/<numero>/config.js`.

- **Informations (17)** : `+help`, `+onepage`, `+ping`, `+botinfo`, `+uptime`, `+serverinfo`, `+membercount`, `+userinfo`, `+avatar`, `+banner`, `+roleinfo`, `+channelinfo`, `+roles`, `+emojis`, `+boosters`, `+inviteinfo`, `+botinvite`.
- **Utilitaires (6)** : `+joinsettings`, `+soutien`, `+honeypot`, `+container`, `+ghostping`, `+variables`.
- **Gestion des Giveaway (6)** : `+giveaway` ouvre le panel Settings Giveaway (salon, prix, titre, description, réaction, durée, gagnants, rôle requis, lanceur, gagnant imposé, lancement) et `+giveaway <durée> <gagnants> <lot>` lance directement ; `+end`, `+pause`, `+unpause`, `+reroll`, `+list`.
- **Modération (21)**, **Protection du serveur (14)**, **Logs (9)**, **Permission (11)**, **Fun (8)**, **Gestion des tickets (10)**, **Gestion Serveur** (`+prison`, `+jail`, `+unjail`) : voir `+help` et `+onepage`.

Toutes les réponses utilisent des containers Discord (Components V2). `+help` permet de lister les commandes par catégorie et `+onepage` affiche toutes les commandes sur une seule page.

## Commandes avec préfixe (« + » par défaut, modifiable dans Buyer/<numero>/config.js)

Toutes les commandes s'utilisent avec le préfixe (ex. `+ban @membre raison`, `+mute @membre 10m spam`, `+clear 20`, `+giveaway 1h 2 lot`). Les arguments se donnent dans l'ordre affiché par `+help` ; en cas d'oubli le bot répond avec l'utilisation.

- `+prison` : panneau Paramètres du système de prison (statut, MP aux prisonniers, salon de prison, rôle prisonnier, logs, synchroniser / désynchroniser le rôle) — catégorie Gestion Serveur
- `+jail <@membre>` / `+unjail <@membre>` : emprisonne (le membre ne voit que le salon de prison, MP avec image) / libère — catégorie Modération
- `+ticket` : panneau Paramètres des tickets ; dans un ticket : `+claim`, `+unclaim`, `+close`, `+reopen`, `+rename`, `+transcript`, `+ticketadd`, `+ticketremove`, `+stars`

- `+onepage` : affiche toutes les commandes du bot sur une seule page (commandes préfixe, giveaway et tickets)
- `+help` : liste des commandes par catégories (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Gestion des salons, Modération, Utilitaires, Gestion des tickets, Protection du serveur, Permission, Logs, Gestion des Giveaway, Fun)
- `+container` : constructeur de container (sections, boutons lien, séparateurs, textes, images, couleur, spoiler, copie d'un container)
- `+soutien` : rôle de statut (un message accepté dans le statut Discord) et rôle de tag (tag du serveur porté)
- `+joinsettings` : message de bienvenue normal ou embed, message en MP, suppression automatique
- `+ghostping` : mention temporaire des nouveaux membres dans des salons choisis
- `+anti` : état des protections du serveur (antilink, antiinvite, antispam, anticaps, antimention, badwords)
- `+honeypot` : salon piège avec sanction automatique
- `+warn`, `+warnings`, `+unwarn`, `+clearwarnings` : gestion des avertissements d'un membre (voir ci-dessous)
- `+giveaway <durée> <gagnants> <lot>` : lance un giveaway (bouton Participer) ; `+end`, `+pause`, `+unpause`, `+reroll` prennent l'ID du giveaway ou de son message ; `+list` liste les giveaways en cours
- `+variables` : variables utilisables dans les messages de bienvenue

Le propriétaire du bot et les administrateurs du serveur peuvent utiliser les commandes (`+joinsettings`, `+soutien`, `+honeypot`, `+container`, `+ghostping`, etc.). Les réglages sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
La version de discord.js du manager doit être au moins 14.28.1 (formulaires avec envoi de fichier et boutons radio).


## Modération, antiraid et logs (décembre 2026)

- Modération (catégorie Modération) : `ban`, `unban`, `kick`, `mute`, `unmute`, `muterole`, `voicemute`, `voiceunmute`, `clear`, `slowmode`, `lock`, `unlock`, `hide`, `unhide`, `renew`, `massiverole`, `emoji`, `warn`, `warnings`, `unwarn`, `clearwarnings`, `jail`, `unjail`.
- Avertissements : `+warn <@membre> [raison]` ajoute un avertissement (MP au membre + log de modération), `+warnings <@membre>` liste ses avertissements numérotés, `+unwarn <@membre> <numéro>` en retire un et `+clearwarnings <@membre>` les supprime tous. Les avertissements sont enregistrés par serveur dans `data/guilds.json` (clé `warns`).
- Protection du serveur : `secur`, `antibot`, `antiadmin`, `antiban`, `antichannel`, `antirole`, `antiupdate`, `antidown`, `antieveryone`, `antiwebhook`, `antilink`, `punition`, `server`, `bypass`.
- Logs : `modlog`, `messagelog`, `raidlog`, `boostlog`, `ticketlog`, `embedlog`, `setalerte`, `setsuggest`, `presetlogs`.
- Le bot doit avoir « Voir les logs du serveur » pour que l'antiraid retrouve l'auteur des actions, et les intents GuildModeration et GuildWebhooks (déjà dans product.json).

## Permissions (décembre 2026)

- Catégorie Permission : `setperm`, `delperm`, `change`, `unchange`, `resetperm`, `public`, `block`, `noperm`, `configperm`, `perm`, `helpall`.
- Niveaux Public, Perm1 à Perm9. Une commande sans niveau garde ses permissions Discord ; dès qu'on lui donne un niveau (`+change <commande> <niveau>`) ou un accès spécifique, le niveau remplace ces permissions.
