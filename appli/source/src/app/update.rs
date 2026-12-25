//! Mises à jour : le manager répond parfois en HTTP simple, donc rien n'est cru sans notre signature.
use p256::ecdsa::{signature::Verifier, Signature, VerifyingKey};
use sha2::{Digest, Sha256};

/// Clé publique (point non compressé). La clé privée n'est jamais dans ce dossier de code.
pub const KEY: &str = include_str!("../../res/cle-publique.txt");

#[derive(Clone, Debug, PartialEq)]
pub struct Offer { pub version: String, pub sha256: String }

pub fn parts(v: &str) -> Option<[u32; 3]> {
    let mut it = v.trim().split('.');
    let mut n = || { let t = it.next()?; if t.is_empty() || t.len() > 4 || !t.bytes().all(|b| b.is_ascii_digit()) { return None; } t.parse().ok() };
    let r = [n()?, n()?, n()?];
    it.next().is_none().then_some(r)
}

/// Strictement plus récente : l'appli ne revient jamais en arrière.
pub fn newer(offer: &str, mine: &str) -> bool { matches!((parts(offer), parts(mine)), (Some(a), Some(b)) if a > b) }

pub fn unhex(t: &str) -> Option<Vec<u8>> {
    let t = t.trim();
    if t.len() % 2 != 0 || !t.is_ascii() { return None; }
    (0..t.len()).step_by(2).map(|i| u8::from_str_radix(&t[i..i + 2], 16).ok()).collect()
}
pub fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }

pub fn message(version: &str, sha256: &str) -> String { format!("GlowBots {version} {sha256}") }

pub fn signed(key: &str, version: &str, sha256: &str, signature: &str) -> bool {
    let check = || {
        let key = VerifyingKey::from_sec1_bytes(&unhex(key)?).ok()?;
        let sig = Signature::from_slice(&unhex(signature)?).ok()?;
        key.verify(message(version, sha256).as_bytes(), &sig).ok()
    };
    check().is_some()
}

/// Lit la réponse de /api/app/version.
pub fn read(key: &str, body: &[u8]) -> Result<Offer, &'static str> {
    let v: serde_json::Value = serde_json::from_slice(body).unwrap_or_default();
    let get = |k: &str| v[k].as_str().unwrap_or("").to_string();
    let (version, sha256, signature) = (get("version"), get("sha256"), get("signature"));
    if parts(&version).is_none() || sha256.len() != 64 { return Err("Le manager n’a pas encore de version à donner."); }
    if !signed(key, &version, &sha256, &signature) { return Err("La nouvelle version n’est pas signée par Glow Bots : elle est refusée."); }
    Ok(Offer { version, sha256 })
}

pub fn intact(bytes: &[u8], sha256: &str) -> bool { hex(&Sha256::digest(bytes)) == sha256 }

#[cfg(test)]
mod tests {
    use super::*;
    use p256::ecdsa::{signature::Signer, SigningKey};

    fn pair() -> (SigningKey, String) {
        let k = SigningKey::from_slice(&[7; 32]).unwrap();
        let p = hex(k.verifying_key().to_encoded_point(false).as_bytes());
        (k, p)
    }
    #[test]
    fn versions() {
        assert!(newer("2.2.0", "2.1.9") && newer("2.10.0", "2.9.9") && newer("3.0.0", "2.99.99"));
        for (a, b) in [("2.1.0", "2.1.0"), ("2.0.9", "2.1.0"), ("2.2", "2.1.0"), ("2.2.0-x", "2.1.0"), ("", "2.1.0"), ("99999.0.0", "2.1.0")] { assert!(!newer(a, b), "{a}"); }
    }
    #[test]
    fn signature_covers_version_and_file() {
        let (k, p) = pair();
        let sha = hex(&Sha256::digest(b"installateur"));
        let sig: Signature = k.sign(message("2.3.0", &sha).as_bytes());
        let sig = hex(&sig.to_bytes());
        assert!(signed(&p, "2.3.0", &sha, &sig));
        assert!(!signed(&p, "2.4.0", &sha, &sig), "autre version");
        assert!(!signed(&p, "2.3.0", &hex(&Sha256::digest(b"autre")), &sig), "autre fichier");
        assert!(!signed(KEY, "2.3.0", &sha, &sig), "autre clé");
        assert!(!signed(&p, "2.3.0", &sha, "00") && !signed(&p, "2.3.0", &sha, &"0".repeat(128)));
        let body = format!(r#"{{"version":"2.3.0","sha256":"{sha}","signature":"{sig}"}}"#);
        assert_eq!(read(&p, body.as_bytes()).unwrap().version, "2.3.0");
        assert!(read(&p, b"<html>").is_err());
        assert!(intact(b"installateur", &sha) && !intact(b"x", &sha));
    }
    #[test]
    fn real_key_is_usable() { assert!(VerifyingKey::from_sec1_bytes(&unhex(KEY).unwrap()).is_ok()); }
}
