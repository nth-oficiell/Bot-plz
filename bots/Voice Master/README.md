# Voice (produit du manager)

Intents privilégiés à activer par le client sur le Developer Portal de son bot : Server Members Intent, Presence Intent et Message Content Intent.
Permissions conseillées : Administrateur (ou Gérer les salons, Déplacer des membres, Rendre muet, Se connecter, Voir les salons, Envoyer des messages).
Commandes (préfixe "=" par défaut, modifiable dans Buyer/<numero>/config.js, et en slash) : /settempvoc, /fsalon, /stats (ou =vc), /bringall, /cleanup, /move, /kick, /voicemove, /voicemoveall, /voicemuteall, /voiceunmuteall, /help, /onepage, /ping, /support.
Seul le propriétaire du bot peut utiliser ces commandes. La base (générateurs, salons temporaires, panneaux de stats) est dans Buyer/<numero>/data/data.json, conservée lors d'une mise à jour.
