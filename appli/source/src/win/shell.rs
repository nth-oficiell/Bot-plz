//! Démarrage avec Windows et petits détails de fenêtre.
use super::*;
use windows::Win32::{Graphics::Dwm::*, System::Registry::*};

const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");

pub fn with_windows(on: bool) {
    unsafe {
        let mut k = HKEY::default();
        if RegCreateKeyW(HKEY_CURRENT_USER, RUN, &mut k).is_err() { return; }
        if on && updater::installed() {
            if let Ok(p) = std::env::current_exe() {
                let t: Vec<u16> = format!("\"{}\" --discret", p.display()).encode_utf16().chain([0]).collect();
                let b = std::slice::from_raw_parts(t.as_ptr() as *const u8, t.len() * 2);
                let _ = RegSetValueExW(k, w!("Glow Bots"), None, REG_SZ, Some(b));
            }
        } else { let _ = RegDeleteValueW(k, w!("Glow Bots")); }
        let _ = RegCloseKey(k);
    }
}

/// L'ancienne appli lançait l'île à part au démarrage de Windows : on enlève ce qui reste d'elle.
pub fn forget_old() {
    unsafe {
        let mut k = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, RUN, None, KEY_READ | KEY_WRITE, &mut k).is_err() { return; }
        let mut old = vec![];
        for i in 0.. {
            let (mut name, mut n) = ([0u16; 256], 256u32);
            let (mut v, mut m) = ([0u16; 1024], 2048u32);
            let r = RegEnumValueW(k, i, Some(windows::core::PWSTR(name.as_mut_ptr())), &mut n, None, None, Some(v.as_mut_ptr() as *mut u8), Some(&mut m));
            if r == ERROR_MORE_DATA { continue; }
            if r.is_err() { break; }
            let name = String::from_utf16_lossy(&name[..n as usize]);
            let v = String::from_utf16_lossy(&v[..m as usize / 2]);
            if name != "Glow Bots" && v.contains("\\Programs\\Glow Bots\\Glow Bots.exe") { old.push(name); }
        }
        for n in old { let _ = RegDeleteValueW(k, &HSTRING::from(n)); }
        let _ = RegCloseKey(k);
    }
}

/// Barre de titre de la couleur du fond. Windows 10 ignore la couleur et garde seulement le mode sombre.
pub fn title_bar(h: HWND, dark: bool) {
    unsafe {
        let on = windows::core::BOOL::from(dark);
        let _ = DwmSetWindowAttribute(h, DWMWA_USE_IMMERSIVE_DARK_MODE, &on as *const _ as *const _, 4);
        let c: u32 = if dark { 0x002e1a17 } else { 0x00fbeef0 }; // 0x00BBGGRR
        let _ = DwmSetWindowAttribute(h, DWMWA_CAPTION_COLOR, &c as *const _ as *const _, 4);
    }
}
