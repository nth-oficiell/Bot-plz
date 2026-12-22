# Bot Manager (Glow Bots)

Installation
1. Remplir config.js (token, ownerIds, staffRoleId, salons, liens de paiement, prix).
2. npm install puis npm start.

Mise à jour d'une installation existante : ne remplace PAS data/ ni Buyer/ (ce sont tes données).
Au démarrage, index.js télécharge automatiquement les fichiers de code modifiés depuis GitHub (dépôt nth-oficiell/Bot-plz, branche main) sans toucher à data/ ni Buyer/. Pour config.js, il garde tes valeurs locales (token, ownerIds, etc.) et ajoute seulement les nouveaux prix/produits du dépôt (prices). La marque affichée (`brand`) suit toujours celle du dépôt (`Glow Bots`).
Produits vendables : un dossier dans bots/ + son prix dans config.js (prices) avec exactement le même nom.
Chaque bot acheté est copié dans Buyer/<numéro>/ ; le bouton vert de mise à jour du panneau le recopie depuis bots/.

Commandes owners ajoutées : `/restartall`, `/sync`, `/stats`, `/errors`, `/suspend`, `/unsuspend`, `/maintenance`, `/annonce`, `/coupon`, `/backup`, `/manager`. `/restartall` redémarre tous les bots actifs en parallèle (8 à la fois) et affiche la progression en direct (bots prêts, échecs, durée). Chaque bot ne peut avoir qu'un seul client connecté : un démarrage en cours est annulé et remplacé par le plus récent (pas de réponses en double).
Bots Manager revendeurs : le produit `Manager` vendu par le manager est un manager personnel ; avec `/manager definir bot:<n°> produits:<noms | tous | aucun>` (ou `/manager voir`, `/manager liste`), vous choisissez les bots que chaque manager vendu a le droit de donner à ses membres. Voir `bots/Manager/README.md`.
`/sync` télécharge les fichiers modifiés depuis GitHub et redémarre seulement les bots dont les fichiers ont changé (les bots déjà à jour restent actifs). Le manager ne redémarre que si ses propres fichiers ont changé : le processus principal (superviseur lancé par l'hébergeur, `utils/supervisor.js`) relance alors le manager dans le même groupe de processus, sans processus détaché caché (un verrou `data/manager.pid` évite deux managers en même temps).
Journal d'erreurs : les erreurs des bots clients et du manager sont conservées dans `data/db.json` (`errors`, 200 dernières) et envoyées dans le salon `channels.errors` de `config.js` si renseigné ; `/errors` les affiche (et `vider:true` vide le journal).
Logs GitHub : les pulls (synchronisation automatique au démarrage et `/sync`) et les événements du dépôt (push, pull requests ouvertes/fusionnées/fermées, relectures et commentaires, branches, tags, issues, releases, workflows GitHub Actions) sont publiés dans le salon `channels.github` de `config.js` (par défaut `1583892425305358366` ; mettre une chaîne vide pour désactiver, ou la variable d'environnement `GITHUB_LOG_CHANNEL`). Le pull automatique de démarrage n'est publié que si des fichiers ont changé ou en cas d'erreur ; `/sync` publie toujours son résultat. Le suivi interroge l'API GitHub toutes les 60 s avec ETag (aucune requête consommée quand rien ne change), garde son état dans `data/githublog.json` et garde les panneaux en attente si le salon est momentanément inaccessible au lieu de brûler le quota. Un `GITHUB_TOKEN` dans les variables d'environnement augmente le quota si besoin.
Les MP d'expiration (J-3, J-1 et fin d'abonnement) sont envoyés automatiquement aux clients.
Codes promo : les clients peuvent enregistrer un code depuis le panier ou le récapitulatif avec le bouton « Code promo ».
Guide des containers Discord (Components V2) pour les futurs bots et panneaux : `docs/containers.md`.
