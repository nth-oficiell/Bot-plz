# Glow Bots, l'appli Windows

Tout en Rust (3.0.0, 25 décembre 2026) : la fenêtre dessine elle-même l'interface avec egui, sans moteur web ni code du site. L'appli ne parle qu'à l'API du manager.

- `src/app/` : ce qui ne dépend pas de Windows, testé par `cargo test` (réglages, connexion, alertes, signature, notifs).
- `src/win/` : Windows. `view.rs` et `bridge.rs` (la page et l'API), `island.rs` (l'île), `tray.rs` (menu et alertes), `signin.rs`, `updater.rs`, `presence.rs`, `music.rs`, `notifs.rs`, `pc.rs`.
- `src/main.rs` : la fenêtre et ce qui relie le tout.
- `src/ui/` : l'interface (pages dans `src/ui/pages/`, style dans `kit.rs`). `src/win/gui.rs` relie la fenêtre Windows à l'interface. `examples/apercu.rs` dessine l'appli en PNG sous Linux pour l'essayer.
- `installateur/` : `construire.sh`, `installe.nsi`, `publier.js`.

## Publier une version
1. Une nouveauté du site doit aussi être ajoutée dans `src/ui/pages/`.
2. Changer `version` dans `Cargo.toml` et ajouter la version en haut de `NEWS` dans `src/ui/frame.rs`.
3. `cargo test`, puis `sh installateur/construire.sh sortie` (il faut mingw-w64, nsis et la cible `x86_64-pc-windows-gnu`).
4. `node installateur/publier.js "sortie/Installer Glow Bots.exe" <version> <signature.pem> <bot-plz>/appli`, puis une PR avec `appli/`.

La clé privée ne va **jamais** dans le dépôt. Sans elle, les applis installées refusent toute nouvelle version.

## Données sur le PC
`%LOCALAPPDATA%\Glow Bots\` : `reglages.json`, `session.dat` (chiffrée pour ce compte Windows), `alertes.txt`, `Navigateur\`. Le rapport à demander en cas de souci est `%LOCALAPPDATA%\Programs\Glow Bots\Glow Bots - rapport.txt`.

L'installateur et l'appli ont en commun le numéro du message « ferme-toi » (`WM_QUITTER`, 0x8004).
