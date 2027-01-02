# Shield (produit du manager)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Server Members Intent et Message Content Intent.
Permissions conseillées : Administrateur. Le rôle du bot doit être placé le plus haut possible.
Les réglages (préfixe, nom) sont dans Buyer/<numero>/config.js (prefix, botName). Le propriétaire du bot est automatiquement "Système".
Les données de chaque client sont dans Buyer/<numero>/data/db.json (conservées lors d'une mise à jour).

## Anti-raid des arrivées

`&joinguard` (owners) : sanctionne les comptes trop récents (`&joinguard age 7`) et les vagues de membres qui arrivent en même temps (`&joinguard vague 10 10` = 10 membres en 10 s). Après une vague, chaque nouvel arrivant est sanctionné pendant quelques minutes (`&joinguard duree 5`). Sanction : `&joinguard sanction kick` ou `ban`. Réglé par serveur, aussi depuis le panel web. Les membres whitelistés sur « Tous les modules » sont épargnés.

## Protections du serveur

`&secur` (owners) ouvre le panneau : antibot, antiadmin, antiban, antichannel et antirole (création, suppression, modification), anti update, anti down, anti everyone, anti webhook, antilink, antiscam (allumé de base), punition (derank, kick ou ban) et verrouillage du serveur (`&server lock`). Les personnes de confiance se règlent avec `&whitelist @membre protections`. Les bots du manager ne sont jamais punis. La première fois, Shield reprend les réglages que le bot Gestion avait sur le même serveur.
