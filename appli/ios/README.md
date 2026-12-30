# Glow Bots, l'appli iOS

Application iPhone/iPad native (SwiftUI, iOS 16 et plus), indépendante : elle parle uniquement à l'API du
manager Glow Bots, sans site ni fenêtre web. Elle reprend l'appli PC : l'adresse du manager est
intégrée (`http://195.123.189.238:25646`, la même que sur PC) et ne se change pas dans l'appli.

- Connexion : « Se connecter avec Discord » ouvre directement Discord dans le navigateur
  (`SFSafariViewController`), sans passer par la page http du manager. Discord revient sur la page GitHub
  de relais (`https://nth-oficiell.github.io/glow-oauth/oauth.html`, `info.redirectUri` de `/api/state`),
  qui renvoie le code à l'appli sur `127.0.0.1:<port>` (flux PKCE). L'appli envoie le code et sa preuve
  PKCE sur `POST /api/app/discord` : le manager échange le code avec Discord et rend une session de
  30 jours gardée dans le trousseau (Keychain). Si la requête d'arrivée sur `127.0.0.1` ne contient
  pas le code (proxy, découpage…), l'appli rend une page qui relit l'adresse complète affichée par le
  navigateur (`location.search`) et l'envoie sur `/__glow` ; le code est ensuite traité de la même façon.
  Si le manager a sa propre adresse de redirection
  (`info.mode` différent de `relay`), l'appli passe par sa page de connexion (`/auth/login`) et
  `POST /api/app/session`, comme l'appli PC.
- Pages natives : Accueil (tuiles, à surveiller, maintenance, dernières actions), Bots (actions groupées,
  recherche, filtres, actions rapides ; fiche bot : aperçu, réglages par serveur et configuration générés
  à partir des formulaires du manager, performances, erreurs, identité, statut, token, code de
  récupération, outils owner), Serveurs, Messages (modèles, envoi immédiat ou programmé, aperçu),
  Erreurs, Historique, Performances, En direct (owners), Ventes, Manager (redémarrage, IA, sauvegardes,
  réglages de config.js), Blacklist, Tickets, Fichiers (dépôt GitHub : parcourir, modifier, créer, envoyer,
  renommer, copier, supprimer, derniers changements et annulation), Équipe (droits et dossiers de bots),
  Mon compte, Réglages de l'appli (adresse, diagnostic, mise à jour).
- Photos et bannières : dans la Configuration d'un bot, les champs image ouvrent Photos. L'image est
  préparée comme sur PC (photo recadrée en carré 512 px, bannière redimensionnée 1360 px, GIF 2 Mo
  maximum) puis envoyée au manager.
- Erreurs détaillées : chaque échec (manager injoignable, connexion Discord, réponse du manager) garde le
  message lisible, l'adresse appelée, le code d'erreur réseau ou HTTP et le début de la réponse, avec
  « Voir les détails » et « Copier ». Les écrans de connexion et « Le manager ne répond pas » ont aussi
  un bouton « Tester la connexion » et « Copier le rapport complet ».
- HTTP : `NSAllowsArbitraryLoads` est autorisé **seul** dans `Info.plist`. Ne pas remettre
  `NSAllowsLocalNetworking` à côté : depuis iOS 10, sa présence fait ignorer `NSAllowsArbitraryLoads`
  et iOS bloque alors `http://195.123.189.238:25646` (c'était la cause du « Le manager ne répond pas »
  alors que le manager répondait).
- Mise à jour : le manager sert `/api/app/ios/version` et `/api/app/ios/ipa` (lus dans la branche
  `ios-build`, dossier `dist/`, par `utils/iosupdate.js`, avec une copie dans `data/` si GitHub ne répond
  pas). L'appli cherche toute seule une version plus récente au lancement, en revenant dans l'appli et
  toutes les 30 minutes, puis vérifie l'empreinte SHA-256. Si le workflow a signé l'IPA (secrets
  `IOS_P12`, `IOS_P12_PASSWORD`, `IOS_PROFILE`), `version.json` contient aussi un lien d'installation
  directe (`itms-services`) : le bandeau de l'accueil et le bouton des réglages ouvrent l'installation
  iOS, qui demande de confirmer et remplace l'ancienne version. Sinon l'appli télécharge l'IPA et le
  bandeau ouvre le partage iOS pour signer avec son certificat et l'installer (Sideloadly, ESign,
  Feather, AltStore, Xcode…). iOS n'autorise pas une installation silencieuse.

## Fichiers

- `GlowBots/main.swift`, `AppDelegate.swift` : lancement, hébergement de l'interface SwiftUI.
- `GlowBots/Core.swift` : couleurs et composants, lecture du JSON, durées, trousseau, page « Accueil » des
  éléments communs.
- `GlowBots/Manager.swift` : adresse, connexion Discord (`AppLogin`), appels API (jeton Bearer), présence
  « En direct », mises à jour.
- `GlowBots/RootView.swift` : écrans de connexion / manager injoignable, pile d'écrans, menu, fenêtres de
  confirmation et de saisie.
- `GlowBots/HomePage.swift`, `BotsPage.swift`, `BotPage.swift` : accueil et bots.
- `GlowBots/SettingsView.swift` : formulaires de réglages et de configuration (générés par le manager,
  pour un bot ou pour le manager lui-même).
- `GlowBots/Images.swift` : préparation des photos et bannières, champ image (PhotosPicker).
- `GlowBots/Pages.swift`, `PagesMore.swift` : serveurs, erreurs, historique, performances, en direct,
  ventes, blacklist, tickets, compte, réglages de l'appli.
- `GlowBots/PageMessages.swift`, `PageFiles.swift`, `PageManager.swift`, `PageTeam.swift` : Messages,
  Fichiers, Manager, Équipe.
- `GlowBots/PanelAddress.swift` : adresse par défaut du manager (fixe).
- `GlowBots/Info.plist` : identifiant `fr.glowbots.app`, version 2.1.5 (build 8), iOS 16 minimum, HTTP
  autorisé (`NSAllowsArbitraryLoads` seul ; les managers sont souvent en `http://IP:port`).

## Construire l'IPA

Sur un Mac avec Xcode : `sh appli/ios/construire.sh` (ou un dossier de sortie en argument). Le script
compile avec `swiftc` pour `arm64` (iOS 16 et plus), fabrique `GlowBots.app` et `GlowBots.ipa`, **non
signé**.

Sur GitHub : le workflow `.github/workflows/ios.yml` fait la même chose à chaque changement dans
`appli/ios/` et dépose l'IPA en artifact (`GlowBots-ios`) et dans la branche `ios-build` (journal, statut,
`GlowBots.ipa`, `dist/version.json` + `dist/GlowBots.ipa` pour la mise à jour depuis le manager). Si le
certificat est dans les secrets GitHub (voir « Signer »), il signe l'IPA, ajoute un lien `install`
(`itms-services`) dans `dist/version.json`, et publie `manifest.plist`, `install.html` et les icônes
pour l'installation par lien.

## Signer

Sans certificat, l'IPA reste non signé : signe-le avec ton certificat (Sideloadly, ESign, Feather,
AltStore, Xcode…). L'identifiant est `fr.glowbots.app` ; avec un profil de provisionnement lié à un
autre identifiant, change-le au moment de signer.

Pour que GitHub signe tout seul (`appli/ios/signer.sh`), ajoute ces secrets dans GitHub :
Settings → Secrets and variables → Actions (jamais dans le dépôt) :

- `IOS_P12` : le certificat `.p12` (avec sa clé privée) encodé en base64 ;
- `IOS_P12_PASSWORD` : son mot de passe ;
- `IOS_PROFILE` : le profil `.mobileprovision` encodé en base64 ;
- `IOS_TEAM_ID` (facultatif) : l'équipe attendue, pour refuser un autre certificat.

Le profil doit être **entreprise** (In-House, `ProvisionsAllDevices`) ou **Ad Hoc** (avec les iPhone
enregistrés). Un profil de développement ou App Store est refusé : Apple n'autorise pas l'installation
par lien avec. Si le profil impose un autre identifiant d'appli que `fr.glowbots.app`, `signer.sh` le
reprend dans `Info.plist` (et l'écrit dans `bundle-id.txt` pour `manifest.plist`). Si le profil est
expiré, le build échoue avec le message dans `journal.txt`.

L'installation par lien demande aussi un hébergement HTTPS : activer GitHub Pages sur le dépôt
(Settings → Pages → Source : branche `ios-build`, dossier `/`). Le site sert alors
`https://nth-oficiell.github.io/Bot-plz/install.html` (bouton « Installer Glow Bots »),
`manifest.plist` et `GlowBots.ipa`. Avec un certificat entreprise, faire confiance au certificat dans
Réglages → Général → VPN et gestion de l'appareil au premier lancement. Un profil Ad Hoc ou entreprise
expire (souvent 1 an) et se renouvelle.
