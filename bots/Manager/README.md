# Bot Manager revendeur (Glow Bots)

Bot Discord **public** (commandes slash) vendu par le manager principal à des revendeurs. Chaque acheteur a son propre manager : il peut y donner à ses membres les bots que le propriétaire du manager principal lui a autorisés, et héberger ces bots avec le token fourni par chaque membre.

## Accès contrôlés par le manager principal

Le propriétaire du manager principal choisit, pour chaque bot Manager vendu, les produits autorisés avec la commande `/manager` de son manager :

- `/manager liste` : liste les bots Manager vendus et leurs bots autorisés.
- `/manager voir bot:<n°>` : affiche les bots autorisés et disponibles pour un Manager.
- `/manager definir bot:<n°> produits:<Gestion, Shield>` : définit les bots autorisés (noms séparés par des virgules, `tous` pour tout autoriser, `aucun` pour tout retirer). Le bot Manager redémarre automatiquement pour appliquer les nouveaux accès.

Le bot `Manager` lui-même n'est jamais autorisé (pas de vente en cascade). Tant qu'aucun bot n'est autorisé, le manager revendeur ne peut rien donner.

## Commandes du manager revendeur

- `/donner bot:<nom> membre:<@membre> [mois:<1-24>]` : propriétaire du manager uniquement. Donne à un membre un bot parmi la liste autorisée, avec une durée (1 mois par défaut). Le membre reçoit un message privé.
- `/bots [membre:<@membre>]` : propriétaire du manager uniquement. Liste les bots donnés (numéro, produit, membre, état, expiration).
- `/prolonger id:<n°> [mois]` : propriétaire du manager uniquement. Ajoute des mois à un bot déjà donné et le relance s'il était arrêté.
- Le membre reçoit un message privé 3 jours avant la fin de son bot, puis le jour où il s'arrête.
- `/retirer id:<n°>` : propriétaire du manager uniquement. Arrête le bot, supprime ses fichiers et retire l'accès au membre.
- `/mesbots [membre:<@membre>]` : affiche ses propres bots (le propriétaire du manager peut voir ceux d'un autre membre). Donne le numéro, l'état et l'expiration.
- `/changetoken` : choisit un de ses bots puis ouvre un formulaire pour coller le token du bot Discord. Le manager vérifie le token, l'enregistre et démarre le bot.
- `/mybot` : informations du bot et temps restant de l'abonnement (seule commande identique à tous les bots du manager ; dans les copies données, son pied de page Glow Bots est remplacé par le nom du produit).

## Fonctionnement des bots donnés

- Le manager copie le modèle du produit autorisé depuis `bots/<produit>` du manager principal vers `data/buyers/<n°>` (dossier `data/` du bot client et `config.js` conservés lors des mises à jour).
- Chaque bot client tourne avec le token fourni par le membre et les commandes prévues par son produit (par exemple `/mybot`, commandes slash ou préfixe du produit).
- Les bots clients sont démarrés automatiquement quand le bot Manager démarre ; ils sont arrêtés quand le bot Manager s'arrête, quand l'abonnement expire ou quand le produit n'est plus autorisé.
- **Mise à jour automatique des modèles** : quand un modèle de bot change dans `bots/` du manager principal (par exemple après `/sync`), chaque bot Manager vérifie les modèles toutes les 10 secondes. Les copies des bots donnés concernés sont mises à jour (fichiers remplacés, `data/` et `config.js` conservés) et les bots de ce modèle qui tournent sont redémarrés automatiquement, sans redémarrage manuel du bot Manager. Les copies se mettent aussi à jour au démarrage du bot Manager.
- **Blacklist globale du manager principal** : les bots donnés (bots perso) sont enregistrés auprès du manager principal. La commande `/bl` du manager principal les bannit aussi sur tous leurs serveurs, `/unbl` les débannit sur tous leurs serveurs, et ils re-bannissent immédiatement un membre blacklisté qui rejoint un de leurs serveurs. L'intent **Server Members** est demandé pour cela ; il est retiré automatiquement si l'application ne l'autorise pas sur son Developer Portal.
- **Sans publicité Glow Bots** : les copies des bots donnés et les réponses du bot Manager ne contiennent pas la marque ni le lien du serveur support Glow Bots. Les pieds de page `© Glow Bots` deviennent le nom du produit, le bouton Support du help, la commande `+support` et le bouton Support du MP « Nouveau serveur » sont retirés, le lien de support Glow Bots est remplacé, et le message de support automatique du manager principal est désactivé pour le produit Manager. Le nom affiché dans le help se change avec `+botname`.
- Les fichiers du bot Manager et de ses bots clients sont dans `Buyer/<n°>/` du manager principal. Les données du manager revendeur (`data/db.json`, `data/buyers/`) sont conservées lors des mises à jour du produit.
- Un token déjà utilisé par un autre bot du manager (ou par le bot Manager lui-même) est refusé.

## Permissions et configuration

- Le propriétaire du bot Manager est le revendeur (`ownerId` dans `config.js`, généré par le manager principal).
- Intent requis : aucun intent privilégié pour le bot Manager (seulement **Guilds**). Les bots clients utilisent les intents de leur propre `product.json` : le membre doit activer sur son Developer Portal les intents demandés par le produit donné (par exemple Server Members Intent et Message Content Intent pour Gestion/Shield).
- Les commandes du bot Manager sont des commandes slash : le bot doit être invité avec le scope `applications.commands` (comme les autres bots du manager).
- Le propriétaire du manager principal peut modifier les accès à tout moment avec `/manager` ; les bots des produits retirés sont arrêtés au redémarrage et ne peuvent plus être donnés.

## Limites

- Le manager revendeur ne gère pas de paiements : `/donner` donne un bot gratuitement contre une durée. Le propriétaire du manager choisit à qui il donne.
- Les tokens des bots clients sont sensibles : ils sont stockés dans `data/db.json` et `data/buyers/<n°>/config.js` du manager revendeur. Ne les partage jamais.
- Chaque bot client utilise une connexion Discord dans le processus du bot Manager : ne donnez pas plus de bots que ce que l'hébergeur peut supporter.
- Le produit nécessite que les modèles des bots autorisés soient présents dans le dossier `bots/` du manager principal.
