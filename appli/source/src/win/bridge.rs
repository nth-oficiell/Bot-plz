//! Les demandes de l'appli au manager. L'interface ne voit jamais la session.
use super::net::{self, Reply};

pub fn api(panel: &str, token: &str, method: &str, path: &str, kind: &str, client: bool, body: &[u8]) -> Reply {
    let mut h = vec![];
    if !kind.is_empty() { h.push(("Content-Type", kind)); }
    if client { h.push(("X-Glow-View", "client")); }
    net::api(method, panel, path, token, &h, body).unwrap_or_else(|_| Reply {
        status: 502, kind: "application/json".into(),
        body: "{\"error\":\"Le manager ne répond pas. Vérifie ta connexion, ou l’adresse du manager si elle a changé.\"}".into(),
    })
}
