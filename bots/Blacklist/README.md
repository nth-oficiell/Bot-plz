# Blacklist (produit du manager)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Server Members Intent et Message Content Intent.
Permissions : Bannir des membres (le bot doit pouvoir bannir sur chaque serveur où il est).
Commandes (préfixe "&" par défaut, modifiable dans Buyer/<numero>/config.js, et en slash) : blacklist, blinfo, revive, unblacklist, unblacklistall, unbanall, help, onepage, ping.
Seul le propriétaire du bot peut utiliser les commandes de blacklist. La base est dans Buyer/<numero>/data/db.json (conservée lors d'une mise à jour).
