//! Ce que la page demande : ses propres fichiers, ou l'API du manager. La page ne voit jamais la session.
use super::net::{self, Reply};

pub const ORIGIN: &str = "https://app.glowbots.invalid";
pub const CSP: &str = "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";

pub fn file(path: &str) -> Option<(&'static str, &'static [u8])> {
    macro_rules! ui { ($f:literal) => { include_bytes!(concat!("../../ui/", $f)) } }
    Some(match path {
        "/" | "/index.html" => ("text/html; charset=utf-8", ui!("index.html")),
        "/desk.js" => ("text/javascript; charset=utf-8", ui!("desk.js")),
        "/app.js" => ("text/javascript; charset=utf-8", ui!("app.js")),
        "/styles.css" => ("text/css; charset=utf-8", ui!("styles.css")),
        "/desk.css" => ("text/css; charset=utf-8", ui!("desk.css")),
        "/verre.css" => ("text/css; charset=utf-8", ui!("verre.css")),
        "/favicon.svg" => ("image/svg+xml", ui!("favicon.svg")),
        "/fredoka.woff2" => ("font/woff2", ui!("fredoka.woff2")),
        _ => return None,
    })
}

/// Le chemin, si l'adresse est bien celle de l'appli.
pub fn path(url: &str) -> Option<&str> {
    let p = url.strip_prefix(ORIGIN)?;
    let p = p.split('#').next()?;
    if p.is_empty() { Some("/") } else { p.starts_with('/').then_some(p) }
}

pub fn api(panel: &str, token: &str, method: &str, path: &str, kind: &str, client: bool, body: &[u8]) -> Reply {
    let mut h = vec![];
    if !kind.is_empty() { h.push(("Content-Type", kind)); }
    if client { h.push(("X-Glow-View", "client")); }
    net::api(method, panel, path, token, &h, body).unwrap_or_else(|_| Reply {
        status: 502, kind: "application/json".into(),
        body: "{\"error\":\"Le manager ne répond pas. Vérifie ta connexion, ou l’adresse du manager si elle a changé.\"}".into(),
    })
}
