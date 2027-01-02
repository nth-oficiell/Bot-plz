# Rank

Donne les rangs du staff, rangés par catégories (Modération, Animation, Gestion…). Containers sans couleur, emojis perso ajoutés par le manager. Préfixe `R?` (modifiable). Toutes les commandes existent en slash et en préfixe, sauf `/mybot`.

## Commencer
1. Mettre le rôle du bot au-dessus de tous les rangs, avec la permission « Gérer les rôles ».
2. `/setup` : le bot lit les rôles, trouve les « Perm » et leurs rangs, montre son plan, puis règle tout. Ou à la main : `/config`, « Créer une catégorie », ses rôles et qui peut utiliser `/rank` dedans.
3. `/rank @membre` : on choisit la catégorie, puis le rang.

## /setup
- Une Perm se reconnaît écrite « Perm 1 », « Perm | », « Perm || », « Perm II », « P1 », même avec des emojis ou une police fantaisie. Une « Perm Gif » n'est pas un niveau.
- Ses rangs sont trouvés d'après la place des rôles (souvent juste en dessous), les membres qui portent les deux, puis l'IA du manager si elle est réglée. L'IA ne lit que les noms, l'ordre et les droits des rôles.
- Rien ne change avant « Tout régler ». Le plan se corrige avec les menus : les rôles Perm, les rangs d'une Perm, une seule échelle ou une catégorie par Perm, qui peut utiliser `/rank`, les logs, la liste du staff.
- Chaque rang donne sa Perm, et la reprend quand le membre change de rang. Ce qui était déjà réglé reste. Tout s'annule pendant une heure.

## Commandes
- Donner : `/rank` (rang temporaire avec `duree`), `/rankup`, `/derank`, `/unrank`
- Voir : `/ranks`, `/rankinfo`, `/historique`
- Régler : `/setup` (tout d'un coup), `/config` (panneau à menus), `/categorie`, `/role`, `/rang`, `/acces`, `/gerant`, `/affiche` (liste du staff tenue à jour)

## Règles
- Un nouveau rang remplace l'ancien de la même catégorie, sauf avec « Garder les rangs du dessous ». Les autres catégories ne bougent pas, sauf si elles sont liées : un seul rang parmi les catégories liées, et `/rankup` passe de l'une à l'autre (la première de la liste est la plus haute).
- Chaque rang a ses réglages (`/config`, puis la catégorie, « Régler un rang », ou `/rang`) : les rangs qu'il peut donner, de n'importe quelle catégorie, les rôles ajoutés avec lui (ils partent avec lui) et les rôles enlevés avec lui (ils ne reviennent pas).
- Un rang choisi dans « Les rangs qu'il peut donner » peut être donné même s'il est aussi haut que le sien. Un gérant ne peut y mettre que des rangs plus bas que son propre rôle.
- Accès : par catégorie, avec une limite possible (« jusqu'à Modérateur »), ou pour toutes les catégories. Les gérants règlent aussi le bot.
- Personne ne change son propre rang, ni celui de quelqu'un d'aussi haut que soi (option « Respecter la hiérarchie »). Le propriétaire du serveur et les owners du bot ne sont pas limités.
- On ne peut pas ajouter comme rang un rôle plus haut que le sien : le bot ne sert pas à contourner les droits de Discord.

## Code
- `src/cmds.js` : toutes les commandes (slash, préfixe et aide). `src/run.js` : lancement, menus et formulaires (`rk:…`).
- `src/ranks.js` : droits et changements de rang. `src/reglages.js` : catégories, rôles, accès (aussi utilisé par le site).
- `src/perms.js` : lit les rôles et relie chaque Perm à ses rangs, sans rien changer. `src/setup.js` : `/setup`, son plan, l'avis de l'IA et l'annulation.
- `src/ecrans.js`, `src/ui.js` : affichage. `src/annonces.js` : logs, annonces, messages privés, liste du staff.
- Données : `data/rank.json`.
