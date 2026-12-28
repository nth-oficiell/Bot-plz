# Rank

Donne les rangs du staff, rangés par catégories (Modération, Animation, Gestion…). Containers sans couleur ni emoji. Préfixe `R?` (modifiable). Toutes les commandes existent en slash et en préfixe, sauf `/mybot`.

## Commencer
1. Mettre le rôle du bot au-dessus de tous les rangs, avec la permission « Gérer les rôles ».
2. `/config`, « Créer une catégorie », puis choisir ses rôles et qui peut utiliser `/rank` dedans.
3. `/rank @membre` : on choisit la catégorie, puis le rang.

## Commandes
- Donner : `/rank` (rang temporaire avec `duree`), `/rankup`, `/derank`, `/unrank`
- Voir : `/ranks`, `/rankinfo`, `/historique`
- Régler : `/config` (panneau à menus), `/categorie`, `/role`, `/rang`, `/acces`, `/gerant`, `/affiche` (liste du staff tenue à jour)

## Règles
- Un nouveau rang remplace l'ancien de la même catégorie, sauf avec « Garder les rangs du dessous ». Les autres catégories ne bougent pas.
- Chaque rang a ses réglages (`/config`, puis la catégorie, « Régler un rang », ou `/rang`) : les rangs qu'il peut donner, de n'importe quelle catégorie, les rôles ajoutés avec lui (ils partent avec lui) et les rôles enlevés avec lui (ils ne reviennent pas).
- Un rang choisi dans « Les rangs qu'il peut donner » peut être donné même s'il est aussi haut que le sien. Un gérant ne peut y mettre que des rangs plus bas que son propre rôle.
- Accès : par catégorie, avec une limite possible (« jusqu'à Modérateur »), ou pour toutes les catégories. Les gérants règlent aussi le bot.
- Personne ne change son propre rang, ni celui de quelqu'un d'aussi haut que soi (option « Respecter la hiérarchie »). Le propriétaire du serveur et les owners du bot ne sont pas limités.
- On ne peut pas ajouter comme rang un rôle plus haut que le sien : le bot ne sert pas à contourner les droits de Discord.

## Code
- `src/cmds.js` : toutes les commandes (slash, préfixe et aide). `src/run.js` : lancement, menus et formulaires (`rk:…`).
- `src/ranks.js` : droits et changements de rang. `src/reglages.js` : catégories, rôles, accès (aussi utilisé par le site).
- `src/ecrans.js`, `src/ui.js` : affichage. `src/annonces.js` : logs, annonces, messages privés, liste du staff.
- Données : `data/rank.json`.
