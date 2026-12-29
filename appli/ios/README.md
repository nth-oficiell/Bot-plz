# Glow Bots, l'appli iOS

Application iPhone/iPad native (SwiftUI, iOS 16 et plus), indépendante : elle parle uniquement à l'API du
manager Glow Bots, sans site ni fenêtre web. Elle reprend l'appli PC : l'adresse du manager est déjà
intégrée (`http://195.123.189.238:25646`, la même que sur PC), et se change seulement dans
« Réglages de l'appli » ou sur l'écran « Le manager ne répond pas ».

- Connexion : comme sur PC. L'appli ouvre la page de connexion Discord du manager dans le navigateur
  (`SFSafariViewController`), écoute le retour sur `127.0.0.1:<port>` (même flux PKCE que PC), échange le
  code sur `POST /api/app/session` et garde le jeton 30 jours dans le trousseau (Keychain).
- Pages natives : Accueil (tuiles, à surveiller, maintenance, dernières actions), Bots (actions groupées,
  recherche, filtres, actions rapides ; fiche bot : aperçu, réglages par serveur et configuration générés
  à partir des formulaires du manager, performances, erreurs, identité, statut, token, code de
  récupération, outils owner), Serveurs, Erreurs, Historique, Performances, En direct (owners), Ventes,
  Blacklist, Tickets, Mon compte, Réglages de l'appli.
- Mise à jour : le manager sert `/api/app/ios/version` et `/api/app/ios/ipa` (lus dans la branche
  `ios-build`, dossier `dist/`, par `utils/iosupdate.js`). L'appli compare la version, télécharge l'IPA,
  vérifie son empreinte SHA-256 puis propose de l'enregistrer ou de l'ouvrir. iOS n'autorise pas une
  installation silencieuse : il faut signer l'IPA avec son certificat puis l'installer (Sideloadly, ESign,
  Feather, AltStore, Xcode…).

## Fichiers

- `GlowBots/main.swift`, `AppDelegate.swift` : lancement, hébergement de l'interface SwiftUI.
- `GlowBots/Core.swift` : couleurs et composants, lecture du JSON, durées, trousseau, page « Accueil » des
  éléments communs.
- `GlowBots/Manager.swift` : adresse, connexion Discord (`AppLogin`), appels API (jeton Bearer), présence
  « En direct », mises à jour.
- `GlowBots/RootView.swift` : écrans de connexion / manager injoignable, pile d'écrans, menu, fenêtres de
  confirmation et de saisie.
- `GlowBots/HomePage.swift`, `BotsPage.swift`, `BotPage.swift` : accueil et bots.
- `GlowBots/SettingsView.swift` : formulaires de réglages et de configuration (générés par le manager).
- `GlowBots/Pages.swift`, `PagesMore.swift` : serveurs, erreurs, historique, performances, en direct,
  ventes, blacklist, tickets, compte, réglages de l'appli.
- `GlowBots/PanelAddress.swift` : adresse par défaut et nettoyage de l'adresse.
- `GlowBots/Info.plist` : identifiant `fr.glowbots.app`, version 2.0.0 (build 2), iOS 16 minimum, HTTP
  autorisé (les managers sont souvent en `http://IP:port`).

## Construire l'IPA

Sur un Mac avec Xcode : `sh appli/ios/construire.sh` (ou un dossier de sortie en argument). Le script
compile avec `swiftc` pour `arm64` (iOS 16 et plus), fabrique `GlowBots.app` et `GlowBots.ipa`, **non
signé**.

Sur GitHub : le workflow `.github/workflows/ios.yml` fait la même chose à chaque changement dans
`appli/ios/` et dépose l'IPA en artifact (`GlowBots-ios`) et dans la branche `ios-build` (journal, statut,
`GlowBots.ipa`, et `dist/version.json` + `dist/GlowBots.ipa` pour la mise à jour depuis le manager).

## Signer

L'IPA n'est pas signé : signe-le avec ton certificat (Sideloadly, ESign, Feather, AltStore, Xcode…).
L'identifiant est `fr.glowbots.app` ; avec un profil de provisionnement lié à un autre identifiant,
change-le au moment de signer.
