//! L'appli en anglais : le même dictionnaire que le site (web/i18n-en.js), lu au démarrage, plus des motifs pour les phrases avec des nombres.
use std::{borrow::Cow, collections::HashMap, sync::{atomic::{AtomicBool, Ordering}, OnceLock}};

static EN: AtomicBool = AtomicBool::new(false);
pub fn set_en(on: bool) { EN.store(on, Ordering::Relaxed); }
pub fn is_en() -> bool { EN.load(Ordering::Relaxed) }

/// Les paires 'français':'anglais' du fichier du site, guillemets simples ou doubles.
fn parse(src: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let b: Vec<char> = src.chars().collect();
    let mut k = 0;
    let read = |k: &mut usize| -> Option<String> {
        let q = b[*k];
        let mut s = String::new();
        *k += 1;
        while *k < b.len() && b[*k] != q { if b[*k] == '\\' && *k + 1 < b.len() { *k += 1; } s.push(b[*k]); *k += 1; }
        *k += 1;
        Some(s)
    };
    let start = src.find("window.GLOW_EN = {").map(|i| src[..i].chars().count()).unwrap_or(0);
    let end = src.find("\n};").map(|i| src[..i].chars().count()).unwrap_or(b.len());
    k = start;
    while k < end {
        if b[k] == '\'' || b[k] == '"' {
            let Some(a) = read(&mut k) else { break };
            while k < end && b[k].is_whitespace() { k += 1; }
            if k < end && b[k] == ':' {
                k += 1;
                while k < end && b[k].is_whitespace() { k += 1; }
                if k < end && (b[k] == '\'' || b[k] == '"') { if let Some(v) = read(&mut k) { out.insert(a, v); } }
            }
        } else { k += 1; }
    }
    // Mots propres à l'appli.
    for (a, v) in [("Réglages de l’appli", "App settings"), ("Aller à…", "Go to…"), ("Langue", "Language"), ("Montrer l’île", "Show the island"), ("L’île", "The island"), ("Fenêtre", "Window"), ("Apparence", "Appearance"), ("Thème", "Theme"), ("Taille", "Size"), ("Alertes", "Alerts"), ("Alertes Windows", "Windows alerts"), ("Ouvrir avec Windows", "Open with Windows"), ("Toujours au-dessus", "Always on top"), ("Page d’ouverture", "Start page"), ("Relié au manager", "Connected to the manager"), ("Quoi de neuf dans Glow Bots", "What's new in Glow Bots"), ("Messages", "Messages"), ("Gérer", "Manage"), ("Surveiller", "Monitor"), ("Owner", "Owner"), ("Où l’envoyer", "Where to send it"), ("Le message", "The message"), ("Aperçu", "Preview"), ("Modèles", "Templates"), ("Messages programmés", "Scheduled messages"), ("Envoyer", "Send"), ("Programmer", "Schedule"), ("Utiliser", "Use"), ("Supprimer", "Delete"), ("Annuler", "Cancel"), ("Enregistrer", "Save"), ("Commandes", "Commands"), ("Commandes par jour", "Commands per day"), ("Commande", "Command"), ("Utilisations", "Uses"), ("À surveiller", "To watch"), ("Dernières actions", "Latest actions"), ("personne connectée", "person online"), ("personnes connectées", "people online"), ("Sauvegarde du manager", "Manager backup"), ("Alertes sur ton téléphone", "Alerts on your phone"), ("Annoncer le Bluetooth", "Announce Bluetooth"), ("Bouton « Rejoindre Glow Bots »", "“Join Glow Bots” button"), ("Ce que je fais", "What I'm doing"), ("Ce qui a changé dans les dernières versions", "What changed in the latest versions"), ("Compte Discord", "Discord account"), ("Connexion", "Sign-in"), ("Couleur", "Color"), ("Depuis combien de temps", "For how long"), ("Elles restent sur ton PC", "They stay on your PC"), ("Fermer la fenêtre la range au lieu de quitter. Clic droit sur l’icône : tes bots", "Closing the window hides it instead of quitting. Right-click the icon: your bots"), ("Garder près de l’heure", "Keep near the clock"), ("La fenêtre reste devant les autres", "The window stays in front of the others"), ("Le bot t’écrit en message privé sur Discord. Ça marche même quand ton ordinateur est éteint.", "The bot sends you a DM on Discord. It works even when your computer is off."), ("Les notifs des autres applis", "Other apps' notifications"), ("Les pages et les boutons bougent en douceur", "Pages and buttons move smoothly"), ("L’appli se lance quand tu allumes le PC", "The app starts when you turn on the PC"), ("L’appli télécharge la nouvelle version et redémarre quand tu ne l’utilises pas", "The app downloads the new version and restarts when you're not using it"), ("L’heure, tes bots, la musique et un minuteur en haut de l’écran", "The time, your bots, music and a timer at the top of the screen"), ("Mises à jour automatiques", "Automatic updates"), ("Mises à jour", "Updates"), ("Montrer leur texte", "Show their text"), ("Montrer que je suis sur le panel", "Show that I'm on the panel"), ("Oublie la connexion sur ce PC", "Forgets the sign-in on this PC"), ("Par exemple « Règle un bot », jamais son nom", "For example “Setting up a bot”, never its name"), ("Pendant une musique, l’île prend la couleur de l’album", "While music plays, the island takes the album's color"), ("Prendre la couleur de la pochette", "Use the cover's color"), ("Quand un bot tombe ou revient, et 3 jours avant la fin d’un abonnement", "When a bot goes down or comes back, and 3 days before a subscription ends"), ("Quand un casque ou une manette se connecte ou s’en va", "When headphones or a controller connect or disconnect"), ("Quoi de neuf", "What's new"), ("Si Discord est ouvert sur ton ordinateur, le téléphone peut rester muet : règle-le dans Discord, Notifications, « Délai d’inactivité ».", "If Discord is open on your computer, your phone may stay silent: change it in Discord, Notifications, “Inactivity timeout”."), ("Sinon, seulement « Nouvelle notif »", "Otherwise, only “New notification”"), ("Statut Discord", "Discord status"), ("Taille de l’île", "Island size"), ("Voir le panel comme un client", "See the panel as a client"), ("Vue client", "Client view"), ("Normale", "Normal"), ("Petite", "Small"), ("Grande", "Large"), ("Adresse du manager", "Manager address"), ("Changer", "Change"), ("Salut", "Hi")] {
        out.entry(a.into()).or_insert_with(|| v.into());
    }
    out
}
fn map() -> &'static HashMap<String, String> { static M: OnceLock<HashMap<String, String>> = OnceLock::new(); M.get_or_init(|| parse(include_str!("../../../../web/i18n-en.js"))) }

const NOUNS: [(&str, &str); 22] = [("bot", "bot"), ("serveur", "server"), ("membre", "member"), ("client", "client"), ("vente", "sale"), ("erreur", "error"), ("fichier", "file"), ("dossier", "folder"), ("jour", "day"), ("heure", "hour"), ("semaine", "week"), ("ticket", "ticket"), ("message", "message"), ("commande", "command"), ("salon", "channel"), ("rôle", "role"), ("cœur", "core"), ("utilisateur", "user"), ("sauvegarde", "backup"), ("minute", "minute"), ("alerte", "alert"), ("arrivée", "join")];
/// « 3 bots », « 1 serveur », « 5 erreur(s) »… ; None si un mot n'est pas connu.
fn units(t: &str) -> Option<String> {
    let w: Vec<&str> = t.split(' ').collect();
    let mut out = vec![];
    let mut k = 0;
    let mut hit = false;
    while k < w.len() {
        let x = w[k].trim_end_matches(',');
        let comma = w[k].ends_with(',');
        let num = x.chars().all(|c| c.is_ascii_digit() || c == '\u{202f}' || c == '\u{a0}' || c == '.');
        if num && !x.is_empty() && k + 1 < w.len() {
            let n = w[k + 1].trim_end_matches(',');
            let c2 = w[k + 1].ends_with(',');
            let base = n.trim_end_matches("(s)").trim_end_matches('s');
            if let Some((_, en)) = NOUNS.iter().find(|(f, _)| *f == base || *f == n) {
                let one = x == "1";
                out.push(format!("{x} {}{}{}", en, if one { "" } else { "s" }, if c2 { "," } else { "" }));
                hit = true; k += 2; continue;
            }
        }
        out.push(format!("{x}{}", if comma { "," } else { "" }));
        if !num { return None; }
        k += 1;
    }
    hit.then(|| out.join(" "))
}
/// « 81 Mo » → « 81 MB », « 2 j 9 h » → « 2 d 9 h ».
fn sizes(t: &str) -> String {
    let w: Vec<&str> = t.split(' ').collect();
    w.iter().enumerate().map(|(k, x)| {
        let after_num = k > 0 && w[k - 1].chars().last().is_some_and(|c| c.is_ascii_digit());
        match (*x, after_num) { ("Mo", true) => "MB", ("Go", true) => "GB", ("Ko", true) => "KB", ("j", true) => "d", (x, _) => x }
    }).collect::<Vec<_>>().join(" ")
}
fn pattern(t: &str) -> Option<String> {
    if let Some(r) = t.strip_prefix(", ") { return Some(format!(", {}", map().get(r).cloned().or_else(|| pattern(r))?)); }
    if let Some(r) = t.strip_prefix("Salut ") { return Some(format!("Hi {}!", r.trim_end_matches('!').trim())); }
    if let Some(r) = t.strip_prefix("expire dans ") { return Some(format!("expires in {}", sizes(r))); }
    if let Some(r) = t.strip_suffix(" en ligne") { return Some(format!("{} online", pattern(r).unwrap_or_else(|| sizes(r)))); }
    if let Some(r) = t.strip_prefix("Bot n°") {
        let (n, what) = r.split_once(' ')?;
        let w = match what { "démarré" => "started".to_string(), "redémarré" => "restarted".into(), "arrêté" => "stopped".into(), "suspendu" => "suspended".into(), "supprimé" => "deleted".into(), x if x.starts_with("prolongé de ") => { let d = &x["prolongé de ".len()..]; format!("extended by {}", units(d).unwrap_or_else(|| d.into())) } x if x.starts_with("renommé : ") => format!("renamed: {}", &x["renommé : ".len()..]), _ => return None };
        return Some(format!("Bot #{n} {w}"));
    }
    if let Some(r) = t.strip_prefix("il y a ") { let (n, u) = r.split_once(' ')?; return Some(format!("{n} {} ago", match u { "j" => "d", x => x })); }
    if t == "à l’instant" || t == "à l'instant" { return Some("just now".into()); }
    if let Some((a, b)) = t.split_once(" sur ") { if a.chars().all(|c| c.is_ascii_digit()) { return Some(format!("{a} of {}", units(b).or_else(|| pattern(b)).unwrap_or_else(|| sizes(b)))); } }
    if let Some(r) = t.strip_prefix("sur ") { return Some(format!("of {}", units(r).unwrap_or_else(|| sizes(r)))); }
    if t.split(' ').any(|x| matches!(x, "Mo" | "Go" | "Ko")) && t.split(' ').count() <= 3 { return Some(sizes(t)); }
    if let Some((a, b)) = t.split_once(" au travail, ") { let b = b.trim_end_matches('.').trim_end_matches(" qui dorment").trim_end_matches(" qui dort"); return Some(format!("{} at work, {b} asleep.", units(a).unwrap_or_else(|| a.into()))); }
    if let Some(r) = t.strip_prefix("Version ") { return Some(format!("Version {r}")); }
    units(t)
}

/// Le texte affiché, traduit si l'appli est en anglais et que la phrase est connue.
pub fn tr(t: &str) -> Cow<'_, str> {
    if !is_en() { return Cow::Borrowed(t); }
    let k = t.trim();
    if k.is_empty() { return Cow::Borrowed(t); }
    if let Some(v) = map().get(k) { return Cow::Owned(t.replacen(k, v, 1)); }
    if k.chars().any(|c| c.is_ascii_digit()) || k.contains("instant") || k.starts_with(", ") || k.starts_with("Salut ") { if let Some(v) = pattern(k) { return Cow::Owned(t.replacen(k, &v, 1)); } }
    Cow::Borrowed(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn traduit() {
        assert!(map().len() > 300);
        set_en(true);
        assert_eq!(tr("Accueil"), "Home");
        assert_eq!(tr("3 bots"), "3 bots");
        assert_eq!(tr("5 serveurs"), "5 servers");
        assert_eq!(tr("il y a 4 min"), "4 min ago");
        assert_eq!(tr("4 sur 12"), "4 of 12");
        assert_eq!(tr("Bonjour à tous"), "Bonjour à tous");
        assert_eq!(tr(", il y a 3 h"), ", 3 h ago");
        assert_eq!(tr("8 sur 10 bots en ligne"), "8 of 10 bots online");
        assert_eq!(tr("81 Mo"), "81 MB");
        assert_eq!(tr("expire dans 2 j 9 h"), "expires in 2 d 9 h");
        assert_eq!(tr("Bot n°5 prolongé de 30 jours"), "Bot #5 extended by 30 days");
        set_en(false);
        assert_eq!(tr("Accueil"), "Accueil");
    }
}
