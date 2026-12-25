//! Textes : nombres, dates et durées en français, et lecture tolérante des réponses du manager.
use chrono::{Datelike, Local, TimeZone};
use serde_json::Value;

/// Le texte d'une valeur ; un nombre devient du texte, le reste devient vide.
pub fn s(v: &Value) -> String {
    match v { Value::String(t) => t.clone(), Value::Number(n) => n.to_string(), _ => String::new() }
}
pub fn n(v: &Value) -> f64 { v.as_f64().or_else(|| v.as_str().and_then(|t| t.parse().ok())).unwrap_or(0.0) }
pub fn i(v: &Value) -> i64 { n(v) as i64 }
pub fn b(v: &Value) -> bool { match v { Value::Bool(b) => *b, Value::Null => false, Value::String(t) => !t.is_empty(), Value::Number(x) => x.as_f64() != Some(0.0), _ => true } }
pub fn list(v: &Value) -> &[Value] { v.as_array().map(Vec::as_slice).unwrap_or(&[]) }
/// Le premier texte rempli.
pub fn first(all: &[&Value]) -> String { all.iter().map(|v| s(v)).find(|t| !t.is_empty()).unwrap_or_default() }

/// « 12 345,6 », avec au plus `digits` chiffres après la virgule.
pub fn dec(x: f64, digits: usize) -> String {
    let t = format!("{:.*}", digits, x.abs());
    let (whole, part) = t.split_once('.').unwrap_or((&t, ""));
    let mut out = String::new();
    for (k, c) in whole.chars().enumerate() {
        if k > 0 && (whole.len() - k) % 3 == 0 { out.push('\u{202f}'); }
        out.push(c);
    }
    let part = part.trim_end_matches('0');
    if !part.is_empty() { out.push(','); out += part; }
    if x < 0.0 && out != "0" { format!("−{out}") } else { out }
}
pub fn num(v: &Value) -> String { dec(n(v), 3) }
/// « — » quand la donnée n'existe pas, au lieu d'un faux 0.
pub fn count(v: &Value) -> String { if v.is_number() { num(v) } else { "—".into() } }
pub fn plural(k: i64, word: &str) -> String { format!("{} {word}{}", dec(k as f64, 0), if k > 1 { "s" } else { "" }) }
pub fn euros(v: f64) -> String {
    let t = if v.fract().abs() < 0.005 { dec(v, 0) } else { let t = format!("{:.2}", v.abs()); let (w, p) = t.split_once('.').unwrap(); format!("{}{},{p}", if v < 0.0 { "−" } else { "" }, dec(w.parse().unwrap_or(0.0), 0)) };
    format!("{t}\u{a0}€")
}
pub fn mo(x: f64) -> String { if x >= 1024.0 { format!("{} Go", dec(x / 1024.0, 1)) } else { format!("{} Mo", dec(x, 0)) } }
pub fn size(x: f64) -> String {
    if x < 1024.0 { format!("{} o", dec(x, 0)) } else if x < 1048576.0 { format!("{} Ko", dec(x / 1024.0, 0)) } else { format!("{} Mo", dec(x / 1048576.0, 1)) }
}

pub fn remaining(ms: i64) -> String {
    if ms <= 0 { return "expiré".into(); }
    let t = ms / 1000;
    let (d, h, m) = (t / 86400, t % 86400 / 3600, t % 3600 / 60);
    if d > 0 { format!("{d} j {h} h") } else if h > 0 { format!("{h} h {m} min") } else { format!("{m} min") }
}
pub fn duration(ms: i64) -> String { remaining(ms.max(1)) }

const MOIS: [&str; 12] = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
pub fn month(k: usize) -> &'static str { MOIS[k.clamp(1, 12) - 1].trim_end_matches('.') }
fn local(ms: i64) -> Option<chrono::DateTime<Local>> { Local.timestamp_millis_opt(ms).single() }
pub fn date(ms: i64) -> String {
    if ms <= 0 { return "—".into(); }
    local(ms).map(|d| format!("{:02} {} {}", d.day(), MOIS[d.month0() as usize], d.year())).unwrap_or("—".into())
}
pub fn date_hour(ms: i64) -> String { local(ms).map(|d| format!("{} {}, {}", d.day(), MOIS[d.month0() as usize], d.format("%H:%M"))).unwrap_or("—".into()) }
pub fn hour(ms: i64) -> String { local(ms).map(|d| d.format("%H:%M:%S").to_string()).unwrap_or_default() }
pub fn minute(ms: i64) -> String { local(ms).map(|d| d.format("%H:%M").to_string()).unwrap_or_default() }
/// « 2027-01-14 », pour les champs de date.
pub fn iso(ms: i64) -> String { if ms <= 0 { String::new() } else { local(ms).map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default() } }
/// « 14/01/2027 » ou « 2027-01-14 » vers « 2027-01-14 ».
pub fn read_date(t: &str) -> Option<String> {
    let t = t.trim();
    chrono::NaiveDate::parse_from_str(t, "%d/%m/%Y").or_else(|_| chrono::NaiveDate::parse_from_str(t, "%Y-%m-%d")).ok()
        .filter(|d| (2020..2100).contains(&d.year())).map(|d| d.format("%Y-%m-%d").to_string())
}
pub fn fr_date(iso: &str) -> String { iso.split('-').rev().collect::<Vec<_>>().join("/") }

pub fn now() -> i64 { chrono::Utc::now().timestamp_millis() }
pub fn ago(ms: i64) -> String {
    if ms <= 0 { return "—".into(); }
    let m = (now() - ms) / 60000;
    if m < 1 { "à l’instant".into() } else if m < 60 { format!("il y a {m} min") } else if m < 1440 { format!("il y a {} h", m / 60) } else { format!("il y a {} j", m / 1440) }
}

/// Sans accents ni majuscules, pour chercher.
pub fn plain(t: &str) -> String {
    t.to_lowercase().chars().map(|c| match c {
        'à' | 'â' | 'ä' | 'á' | 'ã' => 'a', 'é' | 'è' | 'ê' | 'ë' => 'e', 'î' | 'ï' | 'í' => 'i', 'ô' | 'ö' | 'ó' | 'õ' => 'o', 'ù' | 'û' | 'ü' | 'ú' => 'u', 'ç' => 'c', 'ñ' => 'n', '’' => '\'', c => c,
    }).collect()
}
pub fn has(q: &str, all: &[&Value]) -> bool { let q = plain(q.trim()); q.is_empty() || all.iter().any(|v| plain(&s(v)).contains(&q)) }

/// Pour mettre un chemin ou un nom dans une adresse.
pub fn enc(t: &str) -> String {
    t.bytes().map(|c| if c.is_ascii_alphanumeric() || b"-_.~".contains(&c) { (c as char).to_string() } else { format!("%{c:02X}") }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn numbers() {
        assert_eq!(dec(1234567.0, 0), "1\u{202f}234\u{202f}567");
        assert_eq!(dec(3.50, 2), "3,5");
        assert_eq!(dec(-0.001, 0), "0");
        assert_eq!(euros(12.5), "12,50\u{a0}€");
        assert_eq!(euros(1200.0), "1\u{202f}200\u{a0}€");
        assert_eq!(euros(-3.0), "−3\u{a0}€");
        assert_eq!((count(&json!(null)).as_str(), count(&json!(0)).as_str()), ("—", "0"));
        assert_eq!(mo(1536.0), "1,5 Go");
        assert_eq!(plural(2, "vente"), "2 ventes");
    }
    #[test]
    fn durations_and_dates() {
        assert_eq!(remaining(0), "expiré");
        assert_eq!(remaining(90_000_000), "1 j 1 h");
        assert_eq!(remaining(3_700_000), "1 h 1 min");
        assert_eq!(read_date("14/01/2027").as_deref(), Some("2027-01-14"));
        assert_eq!(read_date("2027-01-14").as_deref(), Some("2027-01-14"));
        for bad in ["", "31/02/2027", "demain", "01/01/1900"] { assert_eq!(read_date(bad), None, "{bad}"); }
        assert_eq!(fr_date("2027-01-14"), "14/01/2027");
    }
    #[test]
    fn search() {
        assert!(has("evenement", &[&json!("Événement")]) && has("", &[]) && !has("x", &[&json!("abc")]));
        assert_eq!(enc("a b/é"), "a%20b%2F%C3%A9");
    }
}
