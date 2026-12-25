//! Cherche, vérifie et lance une mise à jour.
use super::*;
use crate::app::update::{self, Offer};
use std::process::Command;

pub fn installed() -> bool { std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("Desinstaller.exe").exists())).unwrap_or(false) }

/// `asked` : la personne a cliqué, elle veut une réponse même s'il n'y a rien.
pub fn look(panel: String, asked: bool) {
    std::thread::spawn(move || {
        let say = |t: &str| if asked { send(Event::NoUpdate(t.into())) };
        if !installed() { return say("Cette copie de l’appli n’est pas installée : lance l’installateur pour avoir les mises à jour."); }
        let r = match net::request("GET", &panel, "/api/app/version", &[], &[], 30) { Ok(r) => r, Err(_) => return say("Le manager ne répond pas. Réessaie dans un instant.") };
        if r.status == 401 { return say("Le manager doit être mis à jour avec /sync."); }
        match update::read(update::KEY, &r.body) {
            Err(e) => say(e),
            Ok(o) if !update::newer(&o.version, crate::VERSION) => say("Tu as déjà la dernière version."),
            Ok(o) => send(Event::Update(o)),
        }
    });
}

pub fn fetch(panel: String, offer: Offer, hidden: bool) {
    std::thread::spawn(move || {
        let r = (|| -> Result<PathBuf, &str> {
            let r = net::request("GET", &panel, "/api/app/installer", &[], &[], 180).map_err(|_| "Le téléchargement a échoué.")?;
            if r.status != 200 { return Err("Le téléchargement a échoué."); }
            if !update::intact(&r.body, &offer.sha256) { return Err("Le téléchargement est abîmé."); }
            save("Installer Glow Bots.exe", &r.body).map_err(|_| "Impossible d’écrire la mise à jour sur ce PC.")?;
            Ok(data().join("Installer Glow Bots.exe"))
        })();
        match r { Ok(p) => send(Event::Ready(p, offer, hidden)), Err(e) => send(Event::NoUpdate(e.into())) }
    });
}

pub fn launch(path: &std::path::Path, hidden: bool) -> bool {
    let mut c = Command::new(path);
    c.arg("/S").arg("/RELANCE");
    if hidden { c.arg("/DISCRET"); }
    c.spawn().is_ok()
}
pub fn clean() { let _ = std::fs::remove_file(data().join("Installer Glow Bots.exe")); }
