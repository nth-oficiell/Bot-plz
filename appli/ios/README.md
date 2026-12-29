# Glow Bots, l'appli iOS

Comme l'appli Windows, l'appli iOS demande l'adresse du manager (vérifiée sur `/api/state`, avec la même
règle de nettoyage : `1.2.3.4:3000`, `http://…` ou `https://…`), puis garde cette adresse et la session.
Elle n'a pas de compte à elle : elle affiche le panneau Glow Bots du manager dans une fenêtre d'app
(`WKWebView`), avec la connexion Discord du site.

- `GlowBots/SetupViewController.swift` : l'écran d'adresse (même message d'erreur que sur PC).
- `GlowBots/PanelViewController.swift` : le panneau, la barre du haut (menu : actualiser, accueil,
  adresse du manager, se déconnecter) et l'écran « Le manager ne répond pas ».
- `GlowBots/RootViewController.swift` : adresse gardée dans les réglages de l'appli ; changer de manager
  efface la session de l'ancien.
- `GlowBots/PanelAddress.swift`, `Theme.swift` : adresse nettoyée, couleurs et fond aurore.
- `GlowBots/Info.plist` : identifiant `fr.glowbots.app`, version 1.0.0, HTTP autorisé (les managers sont
  souvent en `http://IP:port`), micro, appareil photo et pellicule pour les champs du panneau.

## Construire l'IPA

Sur un Mac avec Xcode : `sh appli/ios/construire.sh` (ou un dossier de sortie en argument). Le script
compile avec `swiftc` pour `arm64` (iOS 15 et plus), fabrique `GlowBots.app` et `GlowBots.ipa`, **non signé**.

Sur GitHub : le workflow `.github/workflows/ios.yml` fait la même chose à chaque changement dans
`appli/ios/` et dépose l'IPA en artifact (`GlowBots-ios`). Il publie aussi le journal de construction,
le statut et l'IPA dans la branche `ios-build`.

## Signer

L'IPA n'est pas signé : signe-le avec ton certificat (Sideloadly, ESign, Feather, AltStore, Xcode…).
L'identifiant est `fr.glowbots.app` ; avec un profil de provisionnement lié à un autre identifiant,
change-le au moment de signer.
