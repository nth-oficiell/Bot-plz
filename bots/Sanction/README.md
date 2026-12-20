# Syndicats (produit du manager)

Intent privilégié à activer par le client sur le Developer Portal de son bot : Server Members Intent.
Permissions du bot : Expulser, Bannir, Gérer les rôles, Gérer les messages (et son rôle placé au-dessus des rôles qu'il attribue). Pour le suivi de `/invite` (joins/leaves), ajouter aussi Gérer le serveur.

Configuration dans Discord (propriétaire du bot ou du serveur) :
- /setperm niveau:9 role:@Admin action:Ajouter (niveaux 1 à 12)
- /setgest type:Gestion Staff role:@RoleGS action:Ajouter (Staff, Abus, Animateur)
- /setmute role:@Muted (rôle utilisé par /mute et /tempmute)
- /setchefgestion pour le rôle de chef de gestion

Les données (perms, sanctions, avertissements, mutes, absences) sont dans Buyer/<numero>/data/db.json, conservées lors d'une mise à jour.
Le bot est prévu pour un seul serveur : la configuration des perms est commune à tous les serveurs où il est présent.
Un rôle Owner supplémentaire peut être défini dans Buyer/<numero>/config.js (ownerRoleId).
