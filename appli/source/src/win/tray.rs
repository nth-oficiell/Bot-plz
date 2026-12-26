//! L'icône près de l'heure, son menu et les alertes Windows.
use super::*;
use windows::Win32::{Graphics::Gdi::*, UI::{HiDpi::*, Shell::*}};

pub const ID: u32 = 1;
pub enum Pick { Open, Look, Quit, RestartAll, Page(i64), Act(i64, &'static str) }

fn copy(to: &mut [u16], t: &str) {
    let n = to.len() - 1;
    let mut i = 0;
    for c in t.chars() {
        let mut b = [0u16; 2];
        let e = c.encode_utf16(&mut b);
        if i + e.len() > n { break; }
        to[i..i + e.len()].copy_from_slice(e);
        i += e.len();
    }
    to[i] = 0;
}
fn base(h: HWND) -> NOTIFYICONDATAW { NOTIFYICONDATAW { cbSize: size_of::<NOTIFYICONDATAW>() as u32, hWnd: h, uID: ID, ..Default::default() } }

pub fn add(h: HWND, icon: HICON, tip: &str) {
    let mut n = base(h);
    n.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    n.uCallbackMessage = WM_TRAY;
    n.hIcon = icon;
    copy(&mut n.szTip, tip);
    unsafe { if !Shell_NotifyIconW(NIM_ADD, &n).as_bool() { let _ = Shell_NotifyIconW(NIM_MODIFY, &n); } }
}
pub fn tip(h: HWND, t: &str) { let mut n = base(h); n.uFlags = NIF_TIP; copy(&mut n.szTip, t); unsafe { let _ = Shell_NotifyIconW(NIM_MODIFY, &n); } }
pub fn remove(h: HWND) { unsafe { let _ = Shell_NotifyIconW(NIM_DELETE, &base(h)); } }
pub fn alert(h: HWND, title: &str, text: &str, bad: bool) {
    let mut n = base(h);
    n.uFlags = NIF_INFO;
    n.dwInfoFlags = if bad { NIIF_WARNING } else { NIIF_INFO } | NIIF_RESPECT_QUIET_TIME;
    copy(&mut n.szInfoTitle, title);
    copy(&mut n.szInfo, if text.is_empty() { " " } else { text });
    unsafe { let _ = Shell_NotifyIconW(NIM_MODIFY, &n); }
}

pub fn menu(h: HWND, bots: Option<&[Bot]>) -> Option<Pick> {
    unsafe {
        let m = CreatePopupMenu().ok()?;
        let mut acts: Vec<Pick> = vec![];
        let mut item = |m: HMENU, t: &str, p: Option<Pick>| {
            let id = p.map(|p| { acts.push(p); acts.len() }).unwrap_or(0);
            let _ = AppendMenuW(m, if id == 0 { MF_STRING | MF_GRAYED } else { MF_STRING }, id, &HSTRING::from(t));
        };
        item(m, "Ouvrir le panel", Some(Pick::Open));
        let _ = SetMenuDefaultItem(m, 0, 1);
        let _ = AppendMenuW(m, MF_SEPARATOR, 0, None);
        match bots {
            None => item(m, "Bots : pas encore de nouvelles", None),
            Some(b) => {
                let up = b.iter().filter(|b| b.up()).count();
                item(m, &format!("{up} bot{} en ligne sur {}", if up > 1 { "s" } else { "" }, b.len()), None);
                for x in b.iter().take(30) {
                    let Ok(sub) = CreatePopupMenu() else { continue };
                    item(sub, "Ouvrir sa page", Some(Pick::Page(x.id)));
                    let locked = matches!(x.state.as_str(), "suspended" | "expired" | "no_token");
                    if x.up() { item(sub, "Redémarrer", Some(Pick::Act(x.id, "restart"))); item(sub, "Arrêter", Some(Pick::Act(x.id, "stop"))); }
                    else if !locked { item(sub, "Démarrer", Some(Pick::Act(x.id, "start"))); }
                    let mark = match x.state.as_str() { "online" => "●", "starting" => "◐", "stopped" => "○", _ => "✕" };
                    // « & » souligne une lettre dans un menu : on le double.
                    let _ = AppendMenuW(m, MF_POPUP, sub.0 as usize, &HSTRING::from(format!("{mark}  {}", x.name.replace('&', "&&"))));
                }
                if !b.is_empty() { item(m, "Redémarrer tous les bots", Some(Pick::RestartAll)); }
            }
        }
        let _ = AppendMenuW(m, MF_SEPARATOR, 0, None);
        item(m, "Chercher une mise à jour", Some(Pick::Look));
        item(m, "Quitter Glow Bots", Some(Pick::Quit));
        let mut p = POINT::default();
        let _ = GetCursorPos(&mut p);
        let _ = SetForegroundWindow(h);
        let id = TrackPopupMenu(m, TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_NONOTIFY, p.x, p.y, None, h, None).0 as usize;
        let _ = PostMessageW(Some(h), WM_NULL, WPARAM(0), LPARAM(0));
        let _ = DestroyMenu(m);
        (id > 0 && id <= acts.len()).then(|| acts.swap_remove(id - 1))
    }
}

// Logo du serveur Discord (image brute), qui remplace l'icône Glow Bots dès qu'on l'a.
static LOGO: Mutex<Option<Vec<u8>>> = Mutex::new(None);
static MADE: Mutex<Vec<(i32, isize)>> = Mutex::new(Vec::new());

/// Garde le logo du serveur si c'est bien une image. Renvoie false sinon (rien ne change).
pub fn set_logo(bytes: &[u8]) -> bool {
    if image::load_from_memory(bytes).is_err() { return false; }
    let mut l = LOGO.lock().unwrap();
    if l.as_deref() == Some(bytes) { return false; }
    *l = Some(bytes.to_vec());
    for (_, i) in MADE.lock().unwrap().drain(..) { unsafe { let _ = DestroyIcon(HICON(i as *mut _)); } }
    true
}

// Le logo en rond, à la taille demandée, en icône Windows.
fn logo_icon(s: i32) -> Option<HICON> {
    if let Some(&(_, i)) = MADE.lock().unwrap().iter().find(|(z, _)| *z == s) { return Some(HICON(i as *mut _)); }
    let b = LOGO.lock().unwrap().clone()?;
    let mut img = image::load_from_memory(&b).ok()?.resize_to_fill(s as u32, s as u32, image::imageops::FilterType::Lanczos3).to_rgba8();
    let r = s as f32 / 2.0;
    for (x, y, p) in img.enumerate_pixels_mut() {
        let (dx, dy) = (x as f32 + 0.5 - r, y as f32 + 0.5 - r);
        let a = (r - (dx * dx + dy * dy).sqrt() + 0.5).clamp(0.0, 1.0);
        p[3] = (p[3] as f32 * a) as u8;
    }
    let mut png = Vec::new();
    image::DynamicImage::ImageRgba8(img).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    let i = unsafe { CreateIconFromResourceEx(&png, true, 0x0003_0000, s, s, LR_DEFAULTCOLOR).ok()? };
    MADE.lock().unwrap().push((s, i.0 as isize));
    Some(i)
}

pub fn icon(h: HWND, big: bool) -> HICON {
    unsafe {
        let dpi = GetDpiForWindow(h).max(96);
        let s = GetSystemMetricsForDpi(if big { SM_CXICON } else { SM_CXSMICON }, dpi);
        if let Some(i) = logo_icon(s) { return i; }
        let me = windows::Win32::System::LibraryLoader::GetModuleHandleW(None).unwrap_or_default();
        LoadImageW(Some(me.into()), PCWSTR(1 as *const u16), IMAGE_ICON, s, s, LR_SHARED).map(|i| HICON(i.0)).unwrap_or_default()
    }
}
pub fn repaint(h: HWND) { unsafe { let _ = InvalidateRect(Some(h), None, true); } }
