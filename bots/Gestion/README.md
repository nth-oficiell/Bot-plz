# Bot Gestion (NexStudio)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Message Content Intent, Server Members Intent et Presence Intent.
Permissions du bot : voir les salons, envoyer des messages, intégrer des liens, joindre des fichiers, gérer les messages, gérer les rôles, gérer les salons, expulser/bannir/exclure temporairement des membres, déplacer et rendre sourd des membres en vocal.
Le rôle du bot doit être placé au-dessus des rôles à attribuer.

## Commandes slash (38 commandes)

- **Informations (18)** : `/help`, `/onepage`, `/ping`, `/botinfo`, `/uptime`, `/serverinfo`, `/membercount`, `/userinfo`, `/avatar`, `/banner`, `/roleinfo`, `/channelinfo`, `/roles`, `/emojis`, `/boosters`, `/inviteinfo`, `/support`, `/botinvite`.
- **Utilitaires (6)** : `/joinsettings`, `/soutien`, `/honeypot`, `/container`, `/ghostping`, `/variables`.
- **Protection du serveur (7)** : `/anti` (état des protections), `/antilink`, `/antiinvite`, `/antispam`, `/anticaps`, `/antimention`, `/badwords`.
- **Fun (8)** : `/coinflip`, `/dice`, `/8ball`, `/love`, `/rate`, `/joke`, `/rps`, `/quote`.

**Gestion des Giveaway (préfixe uniquement, pas de slash)** : `+giveaway` ouvre le panel Settings Giveaway (salon, prix, titre, description, réaction, durée, gagnants, rôle requis, lanceur, gagnant imposé, lancement) ; `+giveaway <durée> <gagnants> <lot>` lance directement ; `+end`, `+pause`, `+unpause`, `+reroll`, `+list`.

Les catégories Modération, Messages et Utilitaires ont été retirées : seules `/container` (Gestion des Embeds) et `/honeypot` (Utilitaires) sont conservées.

Toutes les réponses utilisent des containers Discord (Components V2). `/help` permet de lister les commandes par catégorie ou d'afficher l'aide d'une commande.

## Commandes avec préfixe (« + » par défaut, modifiable dans Buyer/<numero>/config.js)

Toutes les commandes slash existent aussi avec le préfixe (ex. `+ban @membre raison`, `+mute @membre 10m spam`, `+clear 20`, `+calc 2+2`). Les arguments se donnent dans l'ordre affiché par `+help` ; en cas d'oubli le bot répond avec l'utilisation. `+help` liste les commandes par catégorie (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Gestion des salons, Utilitaires, Gestion des tickets, Protection du serveur, Gestion des Giveaway, Fun).

- `+ticket` : panneau Paramètres des tickets ; dans un ticket : `+claim`, `+unclaim`, `+close`, `+reopen`, `+rename`, `+transcript`, `+ticketadd`, `+ticketremove`, `+stars`

- `+onepage` : affiche toutes les commandes du bot sur une seule page (commandes slash, giveaway et tickets)
- `+help` : liste des commandes par catégories (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Protection du serveur)
- `+container` : constructeur de container (sections, boutons lien, séparateurs, textes, images, couleur, spoiler, copie d'un container)
- `+soutien` : rôle de statut (un message accepté dans le statut Discord) et rôle de tag (tag du serveur porté)
- `+joinsettings` : message de bienvenue normal ou embed, message en MP, suppression automatique
- `+ghostping` : mention temporaire des nouveaux membres dans des salons choisis
- `+anti` : état des protections du serveur (antilink, antiinvite, antispam, anticaps, antimention, badwords)
- `+honeypot` : salon piège avec sanction automatique
- `+giveaway <durée> <gagnants> <lot>` : lance un giveaway (bouton Participer) ; `+end`, `+pause`, `+unpause`, `+reroll` prennent l'ID du giveaway ou de son message ; `+list` liste les giveaways en cours
- `+variables` : variables utilisables dans les messages de bienvenue
- `+owner` : liste les owners du bot ; `+owner add @membre`, `+owner remove @membre`, `+owner clear` (réservé aux owners). L'owner principal est celui du bot (`ownerId`), les owners ajoutés sont enregistrés dans `data/owners.json` et ont accès à toutes les commandes et protections.
- `+buyer` : liste les buyers du bot ; `+buyeradd @membre [note]`, `+buyerremove @membre`, `+buyerclear confirmer` (réservé aux owners) ; `+buyerinfo @membre` (owners et buyers). Les buyers sont enregistrés dans `data/buyers.json` et ont accès aux commandes et protections comme les owners.
- `+support` : affiche le serveur support (https://discord.gg/qc66WNmGfx).

Le propriétaire du bot et les administrateurs du serveur peuvent utiliser les commandes (`/joinsettings`, `/soutien`, `/honeypot`, `/container`, `/ghostping`, etc.). Les réglages sont enregistrés dans `data/guilds.json` (créé automatiquement, à conserver lors d'une mise à jour).
La version de discord.js du manager doit être au moins 14.28.1 (formulaires avec envoi de fichier et boutons radio).
