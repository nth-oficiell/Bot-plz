//! Statut Discord, par le tuyau local de l'appli Discord.
use super::*;
use serde_json::{json, Value};
use std::{fs::{File, OpenOptions}, io::{Read, Write}, sync::Condvar, time::Duration};

#[derive(Clone, Default, PartialEq)]
pub struct Want { pub on: bool, pub app: String, pub icon: String, pub text: String, pub since: i64, pub button: bool }

static WANT: Mutex<Option<Want>> = Mutex::new(None);
static BELL: Condvar = Condvar::new();
static SAID: Mutex<&str> = Mutex::new("pas encore essayé");

pub fn set(w: Want) {
    let mut g = WANT.lock().unwrap();
    if g.as_ref() != Some(&w) { *g = Some(w); BELL.notify_all(); }
}
pub fn said() -> &'static str { *SAID.lock().unwrap() }

fn put(f: &mut File, op: u32, v: &Value) -> std::io::Result<()> {
    let t = v.to_string();
    let mut b = Vec::with_capacity(t.len() + 8);
    b.extend(op.to_le_bytes());
    b.extend((t.len() as u32).to_le_bytes());
    b.extend(t.as_bytes());
    f.write_all(&b)
}
fn get(f: &mut File) -> std::io::Result<Value> {
    let mut h = [0u8; 8];
    f.read_exact(&mut h)?;
    let n = u32::from_le_bytes(h[4..].try_into().unwrap()) as usize;
    if n > 1 << 20 { return Err(std::io::ErrorKind::InvalidData.into()); }
    let mut b = vec![0; n];
    f.read_exact(&mut b)?;
    Ok(serde_json::from_slice(&b).unwrap_or_default())
}

fn join(app: &str) -> Option<File> {
    for i in 0..10 {
        let Ok(mut f) = OpenOptions::new().read(true).write(true).open(format!(r"\\.\pipe\discord-ipc-{i}")) else { continue };
        if put(&mut f, 0, &json!({ "v": 1, "client_id": app })).is_ok() {
            if let Ok(v) = get(&mut f) { if v["evt"] == "READY" { return Some(f); } *SAID.lock().unwrap() = "refusé par Discord"; return None; }
        }
    }
    *SAID.lock().unwrap() = "Discord est fermé ou ne répond pas";
    None
}

fn activity(w: &Want) -> Value {
    let mut a = json!({ "details": if w.text.is_empty() { "Sur le panel de Glow Bots" } else { &w.text } });
    // L'image du serveur Glow Bots, par son lien (Discord accepte une image https).
    if !w.icon.is_empty() { a["assets"] = json!({ "large_image": w.icon, "large_text": "Glow Bots" }); }
    if w.since > 0 { a["timestamps"] = json!({ "start": w.since / 1000 }); }
    if w.button { a["buttons"] = json!([{ "label": "Rejoindre Glow Bots", "url": "https://discord.gg/glowbots" }]); }
    a
}

pub fn run() {
    std::thread::spawn(|| {
        let mut link: Option<(File, String)> = None;
        let mut shown: Option<Want> = None;
        loop {
            let want = {
                let g = WANT.lock().unwrap();
                // Sans changement, on se réveille quand même : Discord a pu être ouvert entre-temps.
                let (g, _) = BELL.wait_timeout_while(g, Duration::from_secs(20), |w| w.is_none() || *w == shown).unwrap();
                g.clone()
            };
            let Some(w) = want else { continue };
            if !w.on || w.app.is_empty() {
                link = None; // fermer le tuyau enlève le statut
                *SAID.lock().unwrap() = "coupé dans les réglages";
                shown = Some(w);
                continue;
            }
            if link.as_ref().is_some_and(|(_, a)| *a != w.app) { link = None; }
            if link.is_none() { link = join(&w.app).map(|f| (f, w.app.clone())); shown = None; }
            let Some((f, _)) = link.as_mut() else { std::thread::sleep(Duration::from_secs(5)); continue };
            let msg = json!({ "cmd": "SET_ACTIVITY", "args": { "pid": std::process::id(), "activity": activity(&w) }, "nonce": now_ms().to_string() });
            // Renvoyer le même statut sert aussi à voir si Discord est toujours là.
            match put(f, 1, &msg).and_then(|_| get(f)) {
                Ok(v) => { *SAID.lock().unwrap() = if v["evt"] == "ERROR" { "refusé par Discord" } else { "affiché sur Discord" }; shown = Some(w); std::thread::sleep(Duration::from_secs(4)); }
                Err(_) => { link = None; shown = None; }
            }
        }
    });
}
