# Bot Gestion (NexStudio)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Message Content Intent, Server Members Intent et Presence Intent.
Permissions du bot : voir les salons, envoyer des messages, intégrer des liens, joindre des fichiers, gérer les messages, gérer les rôles, gérer les salons, expulser/bannir/exclure temporairement des membres, déplacer et rendre sourd des membres en vocal.
Le rôle du bot doit être placé au-dessus des rôles à attribuer.

## Commandes slash (44 commandes)

- **Informations (17)** : `/help`, `/onepage`, `/ping`, `/botinfo`, `/uptime`, `/serverinfo`, `/membercount`, `/userinfo`, `/avatar`, `/banner`, `/roleinfo`, `/channelinfo`, `/roles`, `/emojis`, `/boosters`, `/inviteinfo`, `/botinvite`.
- **Configuration (13)** : `/config`, `/logs`, `/autorole`, `/modrole`, `/muterole`, `/leave`, `/joinsettings`, `/soutien`, `/honeypot`, `/container`, `/ghostping`, `/variables`, `/testwelcome`.
- **Protection du serveur (7)** : `/anti` (état des protections), `/antilink`, `/antiinvite`, `/antispam`, `/anticaps`, `/antimention`, `/badwords`.
- **Fun (8)** : `/coinflip`, `/dice`, `/8ball`, `/love`, `/rate`, `/joke`, `/rps`, `/quote`.

Les catégories Modération, Messages et Utilitaires ont été retirées : seules `/container` (Gestion des Embeds) et `/honeypot` (Utilitaires) sont conservées.

Toutes les réponses utilisent des containers Discord (Components V2). `/help` permet de lister les commandes par catégorie ou d'afficher l'aide d'une commande.

## Commandes avec préfixe (« + » par défaut, modifiable dans Buyer/<numero>/config.js)

Toutes les commandes slash existent aussi avec le préfixe (ex. `+ban @membre raison`, `+mute @membre 10m spam`, `+clear 20`, `+calc 2+2`). Les arguments se donnent dans l'ordre affiché par `+help` ; en cas d'oubli le bot répond avec l'utilisation. `+help` liste les commandes par catégorie (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Gestion des salons, Utilitaires, Gestion des tickets, Configuration, Protection du serveur, Fun).

- `+ticket` : panneau Paramètres des tickets ; dans un ticket : `+claim`, `+unclaim`, `+close`, `+reopen`, `+rename`, `+transcript`, `+ticketadd`, `+ticketremove`, `+stars`

- `+onepage` : affiche toutes les commandes du bot sur une seule page (commandes slash et commandes de tickets)
- `+help` : liste des commandes par catégories (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Protection du serveur)
- `+container` : constructeur de container (sections, boutons lien, séparateurs, textes, images, couleur, spoiler, copie d'un container)
- `+soutien` : rôle de statut (un message accepté dans le statut Discord) et rôle de tag (tag du serveur porté)
- `+joinsettings` : message de bienvenue normal ou embed, message en MP, suppression automatique
- `+ghostping` : mention temporaire des nouveaux membres dans des salons choisis
- `+anti` : état des protections du serveur (antilink, antiinvite, antispam, anticaps, antimention, badwords)
- `+honeypot` : salon piège avec sanction automatique
- `+variables` : variables utilisables dans les messages de bienvenue

Le propriétaire du bot et les administrateurs du serveur peuvent utiliser les commandes de configuration (`/joinsettings`, `/soutien`, `/honeypot`, `/container`, `/ghostping`, etc.). Les réglages sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
La version de discord.js du manager doit être au moins 14.28.1 (formulaires avec envoi de fichier et boutons radio).
