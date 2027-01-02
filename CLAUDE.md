# Glow Bots

Bots Discord vendus par abonnement, un manager Node qui les fait tourner, un panel web et une
appli Windows en Rust. Règles du projet : `.specify/memory/constitution.md` (à lire en premier).

## Carte
- `index.js`, `commands/`, `events/`, `handlers/` : le manager (bot de vente, `/sync`, owners).
- `utils/runner.js` : charge chaque bot ; `utils/guildconf.js` : modules par serveur ;
  `utils/slash.js` : envoi des commandes slash ; `utils/relance.js` : redémarrage après `/sync` ;
  `utils/botowners.js` : owners de tous les bots ; `utils/oo.js` : `+oo` des bots Gestion (les owners du manager voient tous les salons) ; `utils/arrivee.js` : MP au propriétaire à l'arrivée sur un
  serveur ; `utils/explain.js` : erreurs en clair (`globalThis.__glowWhy` dans les bots) ; `utils/ia.js` : IA facultative (`globalThis.__glowAI` ; +setupall, et réponses quand on mentionne un bot Gestion : `src/iaping.js`) ; `utils/webpanel.js` + `web/` : panel web ;
  `utils/decor.js` + `utils/icones.json` : emojis perso ajoutés à chaque message envoyé (règles texte -> icône ; `docs/containers.md`, partie 7) ;
  `utils/style.js` : style commun de tous les messages, appliqué à l'envoi (boutons gris, pas de titre « Erreur », aide sur une ligne ; règles : `docs/containers.md`, partie 8) ;
  `utils/reponse.js` : réponses aux clics et aux slash en un seul envoi quand c'est prêt en moins de 300 ms ; `utils/vitesse.js` : connexions gardées prêtes, membres chargés d'avance ;
  `utils/ouvriers.js` + `utils/ouvrier.js` : images dessinées dans d'autres fils (`globalThis.__glowOuvriers`, utilisé par `src/toile.js`) ;
  `utils/secur.js` : ancien `+secur` de Gestion repris par Shield ;
  `utils/maj.js` : annonce « UPDATE: 1.0.5 » dans le salon des clients après chaque `/sync` ou redémarrage avec du nouveau.
- `bots/<Nom>/` : un dossier par bot. Gestion : `src/ui.js` (`card`), `src/container.js`
  (routage des boutons par customId), catalogues slash = commandes préfixe ; tickets : `tickets.js` (réglages), `ticketrun.js` (ouverture, fermeture), `ticketplus.js` (menu « Gérer », relance, statistiques).
  `bots/Tribunal`, `bots/Games` : même socle, fichiers de `src/` identiques (`kit.js` fiches, `run.js` commandes et boutons,
  `schema.js` + `reglages.js` tous les réglages pour `/config` et le site, `noms.js` chaque commande se renomme avec `/noms`, `setupall.js` installe tout d'après le `plan.js` de chaque bot).
  Tribunal est caché de `/buybots` (`HIDDEN_PRODUCTS`), présent dans `/add bot` : ne jamais l'annoncer aux clients.
- `appli/source/` : appli Windows (Rust, egui). `appli/version.json` : version servie à l'auto-update.
- `appli/ios/` : appli iOS native (SwiftUI, iOS 16+), indépendante : adresse du manager intégrée, connexion Discord directe avec relais GitHub puis échange PKCE sur `POST /api/app/discord` (flux `/auth/login` gardé pour les managers à redirection propre), uniquement l'API (pas de webview). IPA construit par GitHub Actions dans la branche `ios-build` (`dist/` : `version.json` + `GlowBots.ipa`, servi par `/api/app/ios/version` et `/api/app/ios/ipa` via `utils/iosupdate.js`) ; signé dans le workflow (`appli/ios/signer.sh`) si les secrets `IOS_P12`, `IOS_P12_PASSWORD`, `IOS_PROFILE` existent, avec `manifest.plist` + `install.html` pour l'installation par lien (`itms-services`, GitHub Pages).
- `.specify/`, `.claude/skills/speckit-*` : Spec Kit.

## Règles courtes
- Français, containers sans couleur. Les emojis perso s'ajoutent tout seuls à l'envoi (`utils/decor.js`) : ne pas en écrire dans les textes ; un texte écrit par un client se passe dans `globalThis.__glowBrut(…)`.
- Jamais de token ni de clé privée. Pas d'aide sur Raid, Dmall, Everyone, Boost.
- Une PR par lot depuis `main` à jour ; fusion directe autorisée après vérification.
- Après un changement : dire de faire `/sync` puis redémarrer le manager.
- Un commit qui change un bot vendu écrit son annonce dans son corps, lue telle quelle par les clients : sections « Fixs : », « Ajouts : »,
  « Retraits : », une ligne `- Bot : ce qui change` par point, rien de technique. Sans ces sections, un titre clair « Bot : … » sert d'annonce.

## Vérifier
- Bots et manager : `npm test` (dossier `tests/`, moins de 3 secondes, sans Discord). Lancé aussi à chaque PR.
  Un bug corrigé ou une fonction sensible ajoutée = un essai dans `tests/bots.test.js` ou `tests/manager.test.js`.
  Un fichier de `bots/Gestion/src` changé se recopie dans `bots/Gestion publique/src` (les essais le vérifient).
- Appli : `cd appli/source && cargo test`.
