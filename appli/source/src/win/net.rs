//! Demandes HTTP avec WinHTTP : le proxy de Windows et le HTTPS sont gérés par le système.
use std::ffi::c_void;
use windows::core::{Result, HSTRING, PCWSTR, PWSTR, w};
use windows::Win32::Networking::WinHttp::*;

#[derive(Clone, Debug, Default)]
pub struct Reply { pub status: u16, pub kind: String, pub body: Vec<u8> }

struct Handle(*mut c_void);
impl Drop for Handle { fn drop(&mut self) { if !self.0.is_null() { unsafe { let _ = WinHttpCloseHandle(self.0); } } } }

fn handle(p: *mut c_void) -> Result<Handle> { if p.is_null() { Err(windows::core::Error::from_thread()) } else { Ok(Handle(p)) } }

pub const MAX: usize = 64 << 20;

pub fn request(method: &str, base: &str, path: &str, headers: &[(&str, &str)], body: &[u8], seconds: i32) -> Result<Reply> {
    let (https, rest) = match base.strip_prefix("https://") { Some(r) => (true, r), None => (false, base.trim_start_matches("http://")) };
    let (host, port) = match rest.rsplit_once(':') { Some((h, p)) => (h, p.parse().unwrap_or(80)), None => (rest, if https { 443 } else { 80 }) };
    unsafe {
        let s = handle(WinHttpOpen(w!("GlowBots"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0))?;
        WinHttpSetTimeouts(s.0, 8000, 8000, seconds * 1000, seconds * 1000)?;
        let c = handle(WinHttpConnect(s.0, &HSTRING::from(host), port, 0))?;
        let r = handle(WinHttpOpenRequest(c.0, &HSTRING::from(method), &HSTRING::from(path), PCWSTR::null(), PCWSTR::null(), std::ptr::null(), if https { WINHTTP_FLAG_SECURE } else { WINHTTP_OPEN_REQUEST_FLAGS(0) }))?;
        // Pas de redirection : la session ne part jamais vers une autre adresse.
        WinHttpSetOption(Some(r.0), WINHTTP_OPTION_REDIRECT_POLICY, Some(&WINHTTP_OPTION_REDIRECT_POLICY_NEVER.to_le_bytes()))?;
        let head: String = headers.iter().filter(|(k, v)| !k.contains(['\r', '\n']) && !v.contains(['\r', '\n'])).map(|(k, v)| format!("{k}: {v}\r\n")).collect();
        let wide: Vec<u16> = head.encode_utf16().collect();
        WinHttpSendRequest(r.0, if wide.is_empty() { None } else { Some(&wide) }, if body.is_empty() { None } else { Some(body.as_ptr() as *const c_void) }, body.len() as u32, body.len() as u32, 0)?;
        WinHttpReceiveResponse(r.0, std::ptr::null_mut())?;
        let (mut status, mut n) = (0u32, 4u32);
        WinHttpQueryHeaders(r.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, PCWSTR::null(), Some(&mut status as *mut u32 as *mut c_void), &mut n, std::ptr::null_mut())?;
        let mut kind = [0u16; 256];
        let mut n = (kind.len() * 2) as u32;
        let has = WinHttpQueryHeaders(r.0, WINHTTP_QUERY_CONTENT_TYPE, PCWSTR::null(), Some(kind.as_mut_ptr() as *mut c_void), &mut n, std::ptr::null_mut()).is_ok();
        let kind = if has { PWSTR(kind.as_mut_ptr()).to_string().unwrap_or_default() } else { String::new() };
        let mut out = vec![];
        let mut chunk = vec![0u8; 64 * 1024];
        loop {
            let mut got = 0;
            WinHttpReadData(r.0, chunk.as_mut_ptr() as *mut c_void, chunk.len() as u32, &mut got)?;
            if got == 0 { break; }
            out.extend_from_slice(&chunk[..got as usize]);
            if out.len() > MAX { return Err(windows::Win32::Foundation::E_OUTOFMEMORY.into()); }
        }
        Ok(Reply { status: status as u16, kind, body: out })
    }
}

/// La même chose, avec la session.
pub fn api(method: &str, base: &str, path: &str, token: &str, extra: &[(&str, &str)], body: &[u8]) -> Result<Reply> {
    let auth = format!("Bearer {token}");
    let mut h: Vec<(&str, &str)> = extra.to_vec();
    if !token.is_empty() { h.push(("Authorization", &auth)); }
    request(method, base, path, &h, body, 60)
}

pub fn error_of(r: &Reply) -> String {
    serde_json::from_slice::<serde_json::Value>(&r.body).ok().and_then(|v| v["error"].as_str().map(String::from)).unwrap_or_else(|| format!("Erreur {}", r.status))
}
