# Glow Bots, l'appli Windows

Rust + WebView2. Réécrite le 25 décembre 2026 : l'interface vient de la 2.1.0, tout le reste (`src/`, installateur, signature) est neuf.

- `src/app/` : ce qui ne dépend pas de Windows, testé par `cargo test` (réglages, connexion, alertes, signature, notifs).
- `src/win/` : Windows. `view.rs` et `bridge.rs` (la page et l'API), `island.rs` (l'île), `tray.rs` (menu et alertes), `signin.rs`, `updater.rs`, `presence.rs`, `music.rs`, `notifs.rs`, `pc.rs`.
- `src/main.rs` : la fenêtre et ce qui relie le tout.
- `ui/` : l'interface. `app.js` et `styles.css` sont ceux de `web/` dans bot-plz. `desk.js` et `desk.css` sont à l'appli, `verre.css` est le style iOS 27.
- `installateur/` : `construire.sh`, `installe.nsi`, `publier.js`.

## Publier une version
1. Si le site a changé, recopier `web/app.js` et `web/styles.css` dans `ui/`.
2. Changer `version` dans `Cargo.toml` et ajouter la version en haut de `NEWS` dans `ui/desk.js`.
3. `cargo test`, puis `sh installateur/construire.sh sortie` (il faut mingw-w64, nsis et la cible `x86_64-pc-windows-gnu`).
4. `node installateur/publier.js "sortie/Installer Glow Bots.exe" <version> <signature.pem> <bot-plz>/appli`, puis une PR avec `appli/`.

La clé privée ne va **jamais** dans le dépôt. Sans elle, les applis installées refusent toute nouvelle version.

## Données sur le PC
`%LOCALAPPDATA%\Glow Bots\` : `reglages.json`, `session.dat` (chiffrée pour ce compte Windows), `alertes.txt`, `Navigateur\`. Le rapport à demander en cas de souci est `%LOCALAPPDATA%\Programs\Glow Bots\Glow Bots - rapport.txt`.

L'installateur et l'appli ont en commun le numéro du message « ferme-toi » (`WM_QUITTER`, 0x8004).
