//! Connexion Discord dans le navigateur, et session gardée chiffrée pour ce compte Windows (DPAPI).
use super::*;
use crate::app::login::*;
use serde_json::{json, Value};
use std::{io::{BufRead, BufReader, Write}, net::TcpListener, sync::atomic::AtomicU64, time::{Duration, Instant}};
use windows::Win32::Security::Cryptography::*;
use windows::Win32::Foundation::{HLOCAL, LocalFree};

static TURN: AtomicU64 = AtomicU64::new(0);

pub fn start(panel: String) {
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        let r = run(&panel, turn);
        if TURN.load(Ordering::SeqCst) != turn { return; }
        match r { Ok(t) => send(Event::Logged(t)), Err(e) => send(Event::LoginError(e)) }
    });
}
pub fn cancel() { TURN.fetch_add(1, Ordering::SeqCst); }

fn run(panel: &str, turn: u64) -> Result<String, String> {
    let here = |_| "Connexion impossible sur ce PC. Redémarre l’appli.".to_string();
    let door = TcpListener::bind("127.0.0.1:0").map_err(here)?;
    door.set_nonblocking(true).map_err(here)?;
    let port = door.local_addr().map_err(here)?.port();
    let (state, verifier) = (b64url(&random::<32>()), b64url(&random::<32>()));
    open_url(&format!("{panel}/auth/login?app={port}&state={state}&challenge={}", challenge(&verifier)));
    let end = Instant::now() + Duration::from_secs(300);
    let code = loop {
        if TURN.load(Ordering::SeqCst) != turn { return Err(String::new()); }
        if Instant::now() > end { return Err("La connexion a pris trop de temps. Réessaie.".into()); }
        let Ok((mut s, _)) = door.accept() else { std::thread::sleep(Duration::from_millis(120)); continue };
        let _ = s.set_nonblocking(false);
        let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
        let mut line = String::new();
        let _ = BufReader::new(std::io::Read::take(&s, 4096)).read_line(&mut line);
        let code = code_from(line.trim_end(), &state);
        let text = if code.is_some() { page("C’est bon, tu es connecté", "Tu peux fermer cette page et retourner dans l’appli.") }
            else if line.contains("error=") { page("La connexion n’a pas marché", "Retourne dans l’appli et réessaie.") }
            else { page("Rien ici", "Retourne dans l’appli Glow Bots.") };
        let _ = s.write_all(text.as_bytes());
        if let Some(c) = code { break c; }
    };
    let body = json!({ "code": code, "verifier": verifier }).to_string();
    let r = net::request("POST", panel, "/api/app/session", &[("Content-Type", "application/json")], body.as_bytes(), 20).map_err(|_| "Le manager ne répond pas. Réessaie dans un instant.".to_string())?;
    let v: Value = serde_json::from_slice(&r.body).unwrap_or_default();
    match v["token"].as_str() { Some(t) if r.status == 200 && !t.is_empty() => Ok(t.into()), _ => Err("Connexion expirée. Réessaie.".into()) }
}

fn dpapi(bytes: &[u8], lock: bool) -> Option<Vec<u8>> {
    unsafe {
        let input = CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB::default();
        if lock { CryptProtectData(&input, w!("Glow Bots"), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out).ok()?; }
        else { CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out).ok()?; }
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(out.pbData as *mut _)));
        Some(v)
    }
}
pub fn keep(token: &str) {
    if token.is_empty() { let _ = std::fs::remove_file(data().join("session.dat")); return; }
    if let Some(b) = dpapi(token.as_bytes(), true) { let _ = save("session.dat", &b); }
}
pub fn kept() -> String {
    std::fs::read(data().join("session.dat")).ok().and_then(|b| dpapi(&b, false)).and_then(|b| String::from_utf8(b).ok()).unwrap_or_default()
}
