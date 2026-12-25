//! Un bot tombe, il revient, son abonnement finit bientôt. Reçoit /api/app/pulse toutes les 30 secondes.
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub const SOON_MS: i64 = 3 * 24 * 3600 * 1000;

#[derive(Clone, Debug, PartialEq)]
pub struct Bot { pub id: i64, pub name: String, pub state: String, pub expires: Option<i64> }
impl Bot { pub fn up(&self) -> bool { self.state == "online" || self.state == "starting" } }

#[derive(Clone, Debug, PartialEq)]
pub struct Alert { pub title: String, pub text: String, pub bot: Option<i64>, pub bad: bool }

pub fn read(body: &[u8]) -> Option<Vec<Bot>> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let when = |x: &Value| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64));
    Some(v["bots"].as_array()?.iter().filter_map(|b| Some(Bot {
        id: b["id"].as_i64().or_else(|| b["id"].as_str()?.parse().ok())?,
        name: b["name"].as_str().unwrap_or("Bot").into(),
        state: b["state"].as_str().unwrap_or("").into(),
        expires: when(&b["expiresAt"]),
    })).collect())
}

#[derive(Default)]
pub struct Watch { seen_up: HashSet<i64>, down: HashMap<i64, u32>, fallen: HashSet<i64>, pub told: HashSet<String> }

impl Watch {
    /// Combien de bots sont vraiment tombés : ils tournaient, et ne tournent plus sans qu'on l'ait demandé.
    pub fn fallen(&self) -> usize { self.fallen.len() }

    pub fn step(&mut self, bots: &[Bot], now: i64) -> Vec<Alert> {
        let (mut fell, mut back, mut out) = (vec![], vec![], vec![]);
        for b in bots {
            if b.state == "online" {
                self.seen_up.insert(b.id);
                self.down.remove(&b.id);
                if self.fallen.remove(&b.id) { back.push(b); }
            } else if b.state == "offline" && self.seen_up.contains(&b.id) {
                // Deux relevés de suite : un simple redémarrage ne compte pas.
                let n = self.down.entry(b.id).or_insert(0);
                *n += 1;
                if *n == 2 && self.fallen.insert(b.id) { fell.push(b); }
            } else if b.state != "starting" && b.state != "offline" {
                // Arrêté, suspendu, expiré : c'est voulu.
                self.seen_up.remove(&b.id);
                self.down.remove(&b.id);
                self.fallen.remove(&b.id);
            }
            if let Some(at) = b.expires {
                let left = at - now;
                if left > 0 && left <= SOON_MS && self.told.insert(format!("{}:{at}", b.id)) {
                    let days = (left + 86_399_999) / 86_400_000;
                    let text = if left < 86_400_000 { "Son abonnement finit dans moins de 24 heures.".into() } else { format!("Son abonnement finit dans {days} jours.") };
                    out.push(Alert { title: b.name.clone(), text, bot: Some(b.id), bad: true });
                }
            }
        }
        let known: HashSet<i64> = bots.iter().map(|b| b.id).collect();
        self.fallen.retain(|id| known.contains(id));
        self.down.retain(|id, _| known.contains(id));
        self.seen_up.retain(|id| known.contains(id));
        group(&mut out, &fell, "est tombé", "bots sont tombés", "Clique pour voir ce qui se passe.", true);
        group(&mut out, &back, "est revenu", "bots sont revenus", "Il est de nouveau en ligne.", false);
        out
    }
}

fn group(out: &mut Vec<Alert>, list: &[&Bot], one: &str, many: &str, text: &str, bad: bool) {
    if list.len() > 3 {
        let names = list.iter().take(4).map(|b| b.name.as_str()).collect::<Vec<_>>().join(", ");
        out.push(Alert { title: format!("{} {many}", list.len()), text: format!("{names}{}", if list.len() > 4 { "…" } else { "" }), bot: None, bad });
    } else {
        for b in list { out.push(Alert { title: format!("{} {one}", b.name), text: text.into(), bot: Some(b.id), bad }); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn b(id: i64, state: &str) -> Bot { Bot { id, name: format!("B{id}"), state: state.into(), expires: None } }

    #[test]
    fn falls_then_returns_once() {
        let mut w = Watch::default();
        assert!(w.step(&[b(1, "online")], 0).is_empty());
        assert!(w.step(&[b(1, "offline")], 0).is_empty(), "peut être un redémarrage");
        let a = w.step(&[b(1, "offline")], 0);
        assert_eq!((a.len(), a[0].title.as_str(), a[0].bot, w.fallen()), (1, "B1 est tombé", Some(1), 1));
        assert!(w.step(&[b(1, "offline")], 0).is_empty());
        assert!(w.step(&[b(1, "starting")], 0).is_empty());
        assert_eq!(w.step(&[b(1, "online")], 0)[0].title, "B1 est revenu");
        assert_eq!(w.fallen(), 0);
    }
    #[test]
    fn restart_stop_and_never_started_are_silent() {
        let mut w = Watch::default();
        for s in ["online", "offline", "starting", "online", "stopped", "stopped", "offline", "offline"] { assert!(w.step(&[b(1, s)], 0).is_empty(), "{s}"); }
        assert_eq!(w.fallen(), 0);
    }
    #[test]
    fn expiry_told_once() {
        let mut w = Watch::default();
        let mut x = b(4, "online");
        x.expires = Some(SOON_MS + 10);
        assert!(w.step(&[x.clone()], 0).is_empty());
        assert_eq!(w.step(&[x.clone()], 20)[0].text, "Son abonnement finit dans 3 jours.");
        assert!(w.step(&[x.clone()], 30).is_empty());
        x.expires = Some(SOON_MS * 20);
        assert!(w.step(&[x], 40).is_empty());
    }
    #[test]
    fn many_at_once_make_one_alert() {
        let mut w = Watch::default();
        let all = |s: &str| (1..=5).map(|i| b(i, s)).collect::<Vec<_>>();
        w.step(&all("online"), 0);
        w.step(&all("offline"), 0);
        let a = w.step(&all("offline"), 0);
        assert_eq!((a.len(), a[0].title.as_str(), a[0].bot), (1, "5 bots sont tombés", None));
    }
    #[test]
    fn reads_pulse() {
        let v = read(br#"{"bots":[{"id":3,"name":"Shield","state":"online","expiresAt":null},{"id":"4","name":"Coin","state":"offline","expiresAt":12.0}],"owner":true}"#).unwrap();
        assert_eq!((v.len(), v[1].id, v[1].expires), (2, 4, Some(12)));
        assert!(read(b"{}").is_none());
    }
}
