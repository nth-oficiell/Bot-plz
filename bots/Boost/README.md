# Bot Boost (Glow Bots)

Bot Discord **public** (commandes slash) qui fait rejoindre des comptes membres (tokens) dans un serveur, puis applique des boosts de serveur avec leurs emplacements de boost Nitro.

## Commandes

- `/tokenadd tokens:<liste>` : ajoute une liste de tokens de comptes membres au bot (propriétaire du bot uniquement). Sépare les tokens par des espaces, des virgules ou des retours à la ligne. Les tokens sont enregistrés dans `data/tokens.json` et ne sont jamais affichés dans Discord.
- `/boost serveur:<lien ou ID> nombre:<n>` : fait rejoindre les comptes qui ne sont pas encore membres, puis applique jusqu'à `n` boosts au serveur avec leurs emplacements disponibles (1 à 100). Réponse visible uniquement par toi.
- `/mybot` : informations du bot et temps restant de l'abonnement (identique aux autres bots).

## Fonctionnement

1. `serveur` accepte un lien d'invitation (`https://discord.gg/...`, `https://discord.com/invite/...`), un code d'invitation, ou l'ID du serveur. Avec un ID, le bot crée automatiquement une invitation s'il est dans le serveur et a la permission **Créer une invitation** ; sinon le compte doit pouvoir rejoindre un serveur découvrable.
2. Pour chaque token enregistré : vérification du token, vérification de l'adhésion au serveur, acceptation de l'invitation si besoin, lecture des emplacements de boost (`/users/@me/guilds/premium/subscription-slots`), puis application des boosts (`PUT /guilds/{id}/premium/subscriptions`) jusqu'au nombre demandé.
3. Un compte doit avoir un abonnement Nitro avec des boosts disponibles. Les boosts déjà utilisés ou en cooldown sont ignorés. Les tokens sans boost disponible, invalides, bloqués par un captcha ou qui ne peuvent pas rejoindre sont signalés dans le résultat, sans afficher le token.
4. Les boosts sont appliqués un par un avec une courte pause pour respecter les limites de Discord (gestion automatique des erreurs 429).

## Permissions et configuration

- Les commandes `/tokenadd` et `/boost` sont réservées au propriétaire du bot (`ownerId` dans `Buyer/<numero>/config.js`).
- Le bot Boost n'a besoin d'aucune permission spéciale dans les serveurs pour booster ; s'il est dans le serveur cible et doit créer l'invitation, il lui faut **Créer une invitation**.
- Intent à activer dans le Developer Portal : aucun intent privilégié requis (seulement **Guilds**, par défaut).
- Les données sont dans `Buyer/<numero>/data/tokens.json` et sont conservées lors des mises à jour.

## Limites

- Les tokens de comptes membres sont des identifiants sensibles : ne les partage jamais. L'automatisation de comptes membres (rejoindre, booster) est contraire aux CGU de Discord et peut entraîner des sanctions (captcha, blocage ou bannissement des comptes). Utilise uniquement des comptes dont tu es responsable.
- Discord peut demander un captcha pour faire rejoindre un compte : dans ce cas le compte est ignoré et signalé.
- Un token ne peut booster un serveur que s'il est membre du serveur.
