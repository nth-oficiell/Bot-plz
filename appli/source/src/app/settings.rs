//! Les réglages de l'appli, dans reglages.json. Les noms servent aussi dans la page « Réglages de l’appli ».
use serde_json::{json, Map, Value};

#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
    pub set: Map<String, Value>,
    pub panel: String,
    pub last: String,
    pub version: String,
    pub tried: String,
}

fn defaults() -> Map<String, Value> {
    json!({
        "windows": true, "ranger": true, "dessus": false, "ouvrir": "overview", "taille": 100, "animations": true, "verre": 45, "theme": "aurore", "langue": "fr",
        "ile": true, "ile_taille": "normale", "ile_notifs": true, "ile_texte": true, "ile_couleur": "nuit", "ile_pochette": true, "ile_bluetooth": true, "alertes": true, "statut": true, "statut_page": true, "statut_temps": true, "statut_bouton": true, "maj": true, "favoris": [],
    }).as_object().unwrap().clone()
}

/// Seules les valeurs connues, du bon type et dans les bornes, sont gardées.
fn valid(key: &str, v: &Value) -> bool {
    match key {
        "ouvrir" => matches!(v.as_str(), Some("overview" | "bots" | "servers" | "monitor" | "last")),
        "taille" => v.as_i64().is_some_and(|n| (50..=200).contains(&n)),
        "ile_taille" => matches!(v.as_str(), Some("petite" | "normale" | "grande")),
        "theme" => matches!(v.as_str(), Some("aurore" | "clair")),
        "langue" => matches!(v.as_str(), Some("fr" | "en")),
        "ile_couleur" => matches!(v.as_str(), Some("nuit" | "violet" | "ocean" | "menthe" | "rose" | "braise" | "noir")),
        "verre" => v.as_i64().is_some_and(|n| (0..=100).contains(&n)),
        "favoris" => v.as_array().is_some_and(|l| l.len() <= 500 && l.iter().all(Value::is_i64)),
        _ => defaults().contains_key(key) && v.is_boolean(),
    }
}

impl Default for Settings {
    fn default() -> Self {
        Settings { set: defaults(), panel: crate::PANEL.into(), last: String::new(), version: String::new(), tried: String::new() }
    }
}

impl Settings {
    pub fn parse(text: &str) -> Settings {
        let mut s = Settings::default();
        let Ok(v) = serde_json::from_str::<Value>(text) else { return s };
        if let Some(m) = v["set"].as_object() { for (k, x) in m { s.put(k, x); } }
        if let Some(p) = v["panel"].as_str().and_then(clean_panel) { s.panel = p; }
        s.last = v["last"].as_str().unwrap_or("").into();
        s.version = v["version"].as_str().unwrap_or("").into();
        s.tried = v["tried"].as_str().unwrap_or("").into();
        s
    }
    pub fn text(&self) -> String {
        serde_json::to_string_pretty(&json!({ "set": self.set, "panel": self.panel, "last": self.last, "version": self.version, "tried": self.tried })).unwrap()
    }
    pub fn put(&mut self, key: &str, v: &Value) -> bool {
        if !valid(key, v) { return false; }
        self.set.insert(key.into(), v.clone());
        true
    }
    pub fn on(&self, key: &str) -> bool { self.set.get(key).and_then(Value::as_bool).unwrap_or(false) }
    pub fn num(&self, key: &str) -> i64 { self.set.get(key).and_then(Value::as_i64).unwrap_or(0) }
    pub fn is_fav(&self, id: i64) -> bool { self.set.get("favoris").and_then(Value::as_array).is_some_and(|l| l.iter().any(|x| x.as_i64() == Some(id))) }
    /// La liste des favoris une fois ce bot ajouté, ou enlevé s'il y était.
    pub fn flip_fav(&self, id: i64) -> Value {
        let mut l = self.set.get("favoris").and_then(Value::as_array).cloned().unwrap_or_default();
        if self.is_fav(id) { l.retain(|x| x.as_i64() != Some(id)); } else { l.push(id.into()); }
        l.into()
    }
    /// La page d'ouverture, sous la forme « #/bots ».
    pub fn start(&self) -> String {
        match self.set.get("ouvrir").and_then(Value::as_str) {
            Some("last") if self.last.starts_with("#/") => self.last.clone(),
            Some(p) if p != "last" => format!("#/{p}"),
            _ => "#/overview".into(),
        }
    }
}

/// « 1.2.3.4:3000 », « http://… » ou « https://… » : renvoie l'adresse propre, sans chemin.
pub fn clean_panel(text: &str) -> Option<String> {
    let t = text.trim();
    let (scheme, rest) = match t.split_once("://") {
        Some((s, r)) if s.eq_ignore_ascii_case("http") => ("http", r),
        Some((s, r)) if s.eq_ignore_ascii_case("https") => ("https", r),
        Some(_) => return None,
        None => ("http", t),
    };
    let host = rest.split(['/', '?', '#']).next()?;
    let (name, port) = match host.rsplit_once(':') { Some((n, p)) => (n, Some(p.parse::<u16>().ok().filter(|p| *p > 0)?)), None => (host, None) };
    let good = !name.is_empty() && name.len() <= 253 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') && (name.contains('.') || name.eq_ignore_ascii_case("localhost"));
    if !good { return None; }
    Some(format!("{scheme}://{}{}", name.to_ascii_lowercase(), port.map(|p| format!(":{p}")).unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        assert_eq!(clean_panel(" 1.2.3.4:3000 ").as_deref(), Some("http://1.2.3.4:3000"));
        assert_eq!(clean_panel("https://Panel.Exemple.fr/bots?x").as_deref(), Some("https://panel.exemple.fr"));
        for bad in ["", "bonjour", "ftp://a.fr", "http://a.fr:0", "http://a.fr:99999", "http://moi@a.fr", "a b.fr"] { assert_eq!(clean_panel(bad), None, "{bad}"); }
    }
    #[test]
    fn round_trip_and_bad_values() {
        let mut s = Settings::default();
        assert!(s.put("taille", &json!(125)) && s.put("ile", &json!(false)) && s.put("verre", &json!(80)));
        assert!(!s.put("taille", &json!(9000)) && !s.put("verre", &json!(101)) && !s.put("ile", &json!("oui")) && !s.put("inconnu", &json!(true)));
        assert_eq!(Settings::parse(&s.text()), s);
        assert_eq!(Settings::parse("pas du json"), Settings::default());
    }
    #[test]
    fn favourites() {
        let mut s = Settings::default();
        let l = s.flip_fav(7);
        assert!(s.put("favoris", &l) && s.is_fav(7) && !s.is_fav(8));
        assert!(Settings::parse(&s.text()).is_fav(7));
        assert_eq!(s.flip_fav(7), json!([]));
        assert!(!s.put("favoris", &json!(["7"])) && !s.put("favoris", &json!(true)));
    }
    #[test]
    fn opening_page() {
        let mut s = Settings::default();
        assert_eq!(s.start(), "#/overview");
        s.put("ouvrir", &json!("last"));
        assert_eq!(s.start(), "#/overview");
        s.last = "#/bot/12/config".into();
        assert_eq!(s.start(), "#/bot/12/config");
    }
}
