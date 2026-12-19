# Bot Manager (NexStudio)

Installation
1. Remplir config.js (token, ownerIds, staffRoleId, salons, liens de paiement, prix).
2. npm install puis npm start.

Mise à jour d'une installation existante : ne remplace PAS data/ ni Buyer/ (ce sont tes données).
Au démarrage, index.js télécharge automatiquement les fichiers de code modifiés depuis GitHub (dépôt nth-oficiell/Bot-plz, branche main) sans toucher à data/ ni Buyer/. Pour config.js, il garde tes valeurs locales (token, ownerIds, etc.) et ajoute seulement les nouveaux prix/produits du dépôt (prices).
Produits vendables : un dossier dans bots/ + son prix dans config.js (prices) avec exactement le même nom.
Chaque bot acheté est copié dans Buyer/<numéro>/ ; le bouton vert de mise à jour du panneau le recopie depuis bots/.

Commandes owners ajoutées : `/restartall`, `/sync`, `/stats`, `/suspend`, `/unsuspend`, `/maintenance`, `/annonce`, `/coupon`, `/backup`.
Codes promo : les clients peuvent enregistrer un code depuis le panier ou le récapitulatif avec le bouton « Code promo ».
