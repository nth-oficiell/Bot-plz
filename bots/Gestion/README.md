# Container (produit du manager)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Message Content Intent, Server Members Intent et Presence Intent.
Permissions du bot : voir le salon, envoyer des messages, intégrer des liens, joindre des fichiers, gérer les messages (pour remplacer le constructeur), gérer les rôles (pour +soutien).
Le rôle du bot doit être placé au-dessus des rôles à attribuer.

Commandes avec le préfixe (« + » par défaut, modifiable dans Buyer/<numero>/config.js) :
- +help : liste des commandes par catégories (Home, Informations, Gestion des Embeds, Gestion Rôle, Gestion Serveur, Modérateur)
- +container : constructeur de container (sections, boutons lien, séparateurs, textes, images, couleur, spoiler, copie d'un container)
- +soutien : rôle de statut (un message accepté dans le statut Discord) et rôle de tag (tag du serveur porté)
- +joinsettings : message de bienvenue normal ou embed, message en MP, suppression automatique
- +variables : variables utilisables dans les messages de bienvenue

Le propriétaire du bot et les administrateurs du serveur peuvent utiliser +container, +soutien et +joinsettings. Ce bot n'a pas de commande slash.
Les réglages de +soutien et +joinsettings sont enregistrés dans data/guilds.json (créé automatiquement, à conserver lors d'une mise à jour).
La version de discord.js du manager doit être au moins 14.28.1 (formulaires avec envoi de fichier et boutons radio).
