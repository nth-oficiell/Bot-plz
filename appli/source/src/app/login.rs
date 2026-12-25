//! Connexion Discord : l'appli attend le code sur 127.0.0.1 et prouve qu'elle l'a demandé (PKCE).
use sha2::{Digest, Sha256};

pub fn b64url(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::new();
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..=c.len() { out.push(A[(n >> (18 - 6 * i)) as usize & 63] as char); }
    }
    out
}

pub fn challenge(verifier: &str) -> String { b64url(&Sha256::digest(verifier.as_bytes())) }

/// Le code, si la première ligne de la demande porte bien notre `state`.
pub fn code_from(line: &str, state: &str) -> Option<String> {
    let query = line.strip_prefix("GET /?")?.split(' ').next()?;
    let get = |k: &str| query.split('&').find_map(|p| p.strip_prefix(k)?.strip_prefix('='));
    let code = get("code")?;
    let ok = get("state")? == state && !code.is_empty() && code.len() <= 200 && code.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    ok.then(|| code.to_string())
}

pub fn page(title: &str, text: &str) -> String {
    let body = format!("<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Glow Bots</title><style>body{{margin:0;height:100vh;display:grid;place-content:center;gap:8px;text-align:center;background:radial-gradient(60% 60% at 30% 20%,#4b38b8,transparent),radial-gradient(50% 50% at 80% 80%,#23708b,transparent),#0e0d1a;color:#f5f5f7;font:17px system-ui,sans-serif}}h1{{margin:0;font-size:30px}}p{{margin:0;color:#e3e3ea}}</style><h1>{title}</h1><p>{text}</p></html>");
    format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}", body.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn known_challenge() {
        // Exemple de la RFC 7636.
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        assert_eq!(b64url(&[1; 32]).len(), 43);
    }
    #[test]
    fn only_our_state() {
        assert_eq!(code_from("GET /?code=ab-c_1&state=XYZ HTTP/1.1", "XYZ").as_deref(), Some("ab-c_1"));
        for bad in ["GET /?code=abc&state=autre HTTP/1.1", "GET /favicon.ico HTTP/1.1", "GET /?state=XYZ HTTP/1.1", "GET /?code=a%22b&state=XYZ HTTP/1.1", ""] { assert_eq!(code_from(bad, "XYZ"), None, "{bad}"); }
    }
}
