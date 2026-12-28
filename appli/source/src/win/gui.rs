//! La fenêtre dessine l'appli elle-même : Windows donne la souris et le clavier, egui dit quoi peindre,
//! et les pixels partent à l'écran avec GDI. Pas de moteur web, pas de carte graphique obligatoire.
use crate::ui::{kit, soft::Paint, App, Out};
use egui::{pos2, vec2, Event as E, Key, Modifiers, PointerButton, Pos2, Rect};
use std::{cell::{Cell, RefCell}, time::{Duration, Instant}};
use windows::core::PCWSTR;
use windows::Win32::{Foundation::*, Graphics::Gdi::*, System::{DataExchange::*, Memory::*}, UI::{HiDpi::GetDpiForWindow, Input::KeyboardAndMouse::*, WindowsAndMessaging::*}};

pub const T_FRAME: usize = 9;

struct Gui {
    app: App,
    ctx: egui::Context,
    paint: Paint,
    events: Vec<E>,
    start: Instant,
    pw: i32,
    ph: i32,
    zoom: f32,
    cursor: egui::CursorIcon,
    inside: bool,
    high: u16,
    shown: bool,
}

thread_local! {
    static G: RefCell<Option<Gui>> = const { RefCell::new(None) };
    /// Quand la prochaine image est déjà prévue.
    static DUE: Cell<Option<Instant>> = const { Cell::new(None) };
}

/// Si Windows rappelle la fenêtre pendant qu'elle se dessine, on passe au lieu de planter.
fn with<R>(f: impl FnOnce(&mut Gui) -> R) -> Option<R> { G.with(|g| g.try_borrow_mut().ok()?.as_mut().map(f)) }

/// Les polices viennent de Windows ; Fredoka est dans l'appli.
fn fonts() -> kit::Fonts {
    let dir = std::env::var("WINDIR").unwrap_or_else(|_| "C:\\Windows".into()) + "\\Fonts\\";
    let read = |n: &str| std::fs::read(format!("{dir}{n}")).ok();
    kit::Fonts {
        body: ["segoeui.ttf", "seguisym.ttf", "seguiemj.ttf", "arial.ttf"].iter().filter_map(|n| read(n)).collect(),
        strong: read("seguisb.ttf").or_else(|| read("arialbd.ttf")),
        mono: read("consola.ttf").or_else(|| read("cour.ttf")),
    }
}

pub fn open(app: App, zoom: i64) {
    let ctx = egui::Context::default();
    ctx.set_fonts(kit::fonts(fonts()));
    G.with(|g| *g.borrow_mut() = Some(Gui { app, ctx, paint: Paint::default(), events: vec![], start: Instant::now(), pw: 0, ph: 0, zoom: zoom as f32 / 100.0, cursor: Default::default(), inside: false, high: 0, shown: true }));
}

/// Agir sur l'appli (réponses, connexion…). Ne pas appeler Windows dedans.
pub fn app<R>(f: impl FnOnce(&mut App) -> R) -> Option<R> { with(|g| f(&mut g.app)) }
pub fn zoom(pct: i64) { with(|g| g.zoom = pct as f32 / 100.0); }
pub fn shown(on: bool) { with(|g| g.shown = on); }

/// Redessiner bientôt. Relancer un minuteur le remet à zéro : si une image est déjà prévue avant, on n'y touche pas,
/// sinon l'appli resterait figée tant que la souris bouge.
pub fn soon(h: HWND, ms: u32) {
    let at = Instant::now() + Duration::from_millis(ms as u64);
    if DUE.get().is_some_and(|d| d <= at) { return; }
    DUE.set(Some(at));
    unsafe { SetTimer(Some(h), T_FRAME, ms.max(1), None); }
}

fn scale(h: HWND) -> f32 { with(|g| g.zoom).unwrap_or(1.0) * unsafe { GetDpiForWindow(h) }.max(96) as f32 / 96.0 }

fn mods() -> Modifiers {
    let down = |k: VIRTUAL_KEY| unsafe { GetKeyState(k.0 as i32) } < 0;
    let ctrl = down(VK_CONTROL);
    Modifiers { alt: down(VK_MENU), ctrl, shift: down(VK_SHIFT), mac_cmd: false, command: ctrl }
}

fn key(vk: u16) -> Option<Key> {
    Some(match VIRTUAL_KEY(vk) {
        VK_LEFT => Key::ArrowLeft, VK_RIGHT => Key::ArrowRight, VK_UP => Key::ArrowUp, VK_DOWN => Key::ArrowDown,
        VK_ESCAPE => Key::Escape, VK_TAB => Key::Tab, VK_BACK => Key::Backspace, VK_RETURN => Key::Enter, VK_SPACE => Key::Space,
        VK_INSERT => Key::Insert, VK_DELETE => Key::Delete, VK_HOME => Key::Home, VK_END => Key::End, VK_PRIOR => Key::PageUp, VK_NEXT => Key::PageDown,
        VK_F1 => Key::F1, VK_F2 => Key::F2, VK_F3 => Key::F3, VK_F4 => Key::F4, VK_F5 => Key::F5, VK_F6 => Key::F6,
        VK_F7 => Key::F7, VK_F8 => Key::F8, VK_F9 => Key::F9, VK_F10 => Key::F10, VK_F11 => Key::F11, VK_F12 => Key::F12,
        _ if (0x30..=0x39).contains(&vk) || (0x41..=0x5a).contains(&vk) => return Key::from_name(&char::from(vk as u8).to_string()),
        _ => return None,
    })
}

pub fn clip_get(h: HWND) -> Option<String> {
    unsafe {
        OpenClipboard(Some(h)).ok()?;
        let t = GetClipboardData(13).ok().and_then(|d| {
            let g = HGLOBAL(d.0);
            let p = GlobalLock(g) as *const u16;
            if p.is_null() { return None; }
            let mut n = 0;
            while *p.add(n) != 0 { n += 1; }
            let s = String::from_utf16_lossy(std::slice::from_raw_parts(p, n));
            let _ = GlobalUnlock(g);
            Some(s)
        });
        let _ = CloseClipboard();
        t
    }
}

pub fn clip_set(h: HWND, t: &str) {
    let wide: Vec<u16> = t.encode_utf16().chain([0]).collect();
    unsafe {
        if OpenClipboard(Some(h)).is_err() { return; }
        let _ = EmptyClipboard();
        if let Ok(g) = GlobalAlloc(GMEM_MOVEABLE, wide.len() * 2) {
            let p = GlobalLock(g) as *mut u16;
            if !p.is_null() {
                std::ptr::copy_nonoverlapping(wide.as_ptr(), p, wide.len());
                let _ = GlobalUnlock(g);
                let _ = SetClipboardData(13, Some(HANDLE(g.0)));
            }
        }
        let _ = CloseClipboard();
    }
}

fn at(h: HWND, lp: LPARAM) -> Pos2 {
    let z = scale(h);
    pos2((lp.0 & 0xffff) as i16 as f32 / z, ((lp.0 >> 16) & 0xffff) as i16 as f32 / z)
}

/// La souris et le clavier. Renvoie `Some` si le message est pris.
pub fn input(h: HWND, m: u32, wp: WPARAM, lp: LPARAM) -> Option<LRESULT> {
    let push = |e: E| { with(|g| g.events.push(e)); soon(h, 1); };
    let button = |b: PointerButton, pressed: bool| {
        let pos = at(h, lp);
        unsafe { if pressed { SetCapture(h); let _ = SetFocus(Some(h)); } else { let _ = ReleaseCapture(); } }
        push(E::PointerButton { pos, button: b, pressed, modifiers: mods() });
    };
    match m {
        WM_MOUSEMOVE => {
            if with(|g| !std::mem::replace(&mut g.inside, true)) == Some(true) {
                let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: h, dwHoverTime: 0 };
                unsafe { let _ = TrackMouseEvent(&mut t); }
            }
            push(E::PointerMoved(at(h, lp)));
        }
        0x02A3 => { with(|g| g.inside = false); push(E::PointerGone); }
        WM_LBUTTONDOWN | WM_LBUTTONDBLCLK => button(PointerButton::Primary, true),
        WM_LBUTTONUP => button(PointerButton::Primary, false),
        WM_RBUTTONDOWN | WM_RBUTTONDBLCLK => button(PointerButton::Secondary, true),
        WM_RBUTTONUP => button(PointerButton::Secondary, false),
        WM_MBUTTONDOWN => button(PointerButton::Middle, true),
        WM_MBUTTONUP => button(PointerButton::Middle, false),
        WM_MOUSEWHEEL | WM_MOUSEHWHEEL => {
            let d = ((wp.0 >> 16) & 0xffff) as i16 as f32 / 120.0;
            let delta = if m == WM_MOUSEWHEEL { vec2(0.0, d) } else { vec2(-d, 0.0) };
            let md = mods();
            push(E::MouseWheel { unit: egui::MouseWheelUnit::Line, delta, modifiers: md, phase: egui::TouchPhase::Move, source: egui::MouseWheelSource::Wheel });
        }
        WM_KEYDOWN | WM_SYSKEYDOWN | WM_KEYUP | WM_SYSKEYUP => {
            let pressed = m == WM_KEYDOWN || m == WM_SYSKEYDOWN;
            let md = mods();
            let vk = wp.0 as u16;
            if pressed && md.ctrl && !md.alt {
                match vk { 0x43 => push(E::Copy), 0x58 => push(E::Cut), 0x56 => { if let Some(t) = clip_get(h) { push(E::Paste(t)); } } _ => {} }
            }
            if let Some(k) = key(vk) { push(E::Key { key: k, physical_key: None, pressed, repeat: pressed && (lp.0 >> 30) & 1 == 1, modifiers: md }); }
            // Alt+F4 et le menu système restent à Windows.
            if m == WM_SYSKEYDOWN || m == WM_SYSKEYUP { return None; }
        }
        WM_CHAR => {
            let c = wp.0 as u16;
            let t = if (0xd800..0xdc00).contains(&c) { with(|g| g.high = c); return Some(LRESULT(0)); }
                else if (0xdc00..0xe000).contains(&c) { String::from_utf16_lossy(&[with(|g| g.high).unwrap_or(0), c]) }
                else { String::from_utf16_lossy(&[c]) };
            if t.chars().all(|c| !c.is_control()) && !mods().ctrl { push(E::Text(t)); }
        }
        WM_SETFOCUS | WM_KILLFOCUS => push(E::WindowFocused(m == WM_SETFOCUS)),
        WM_SETCURSOR if (lp.0 & 0xffff) as u32 == HTCLIENT => {
            let c = with(|g| g.cursor).unwrap_or_default();
            use egui::CursorIcon as C;
            let id: PCWSTR = match c { C::PointingHand => IDC_HAND, C::Text => IDC_IBEAM, C::ResizeHorizontal | C::ResizeColumn => IDC_SIZEWE, C::ResizeVertical | C::ResizeRow => IDC_SIZENS, C::NotAllowed | C::NoDrop => IDC_NO, C::Wait | C::Progress => IDC_WAIT, C::Move | C::Grab | C::Grabbing => IDC_SIZEALL, _ => IDC_ARROW };
            unsafe { SetCursor(LoadCursorW(None, id).ok()); }
        }
        _ => return None,
    }
    Some(LRESULT(0))
}

/// Une image de l'appli : renvoie ce qu'elle demande, et quand redessiner.
pub fn frame(h: HWND) -> Vec<Out> {
    unsafe { let _ = KillTimer(Some(h), T_FRAME); }
    DUE.set(None);
    let mut r = RECT::default();
    unsafe { let _ = GetClientRect(h, &mut r); }
    let (w, hh) = (r.right.max(1), r.bottom.max(1));
    let z = scale(h);
    let Some((outs, copy, delay, zone)) = with(|g| {
        let input = egui::RawInput {
            screen_rect: Some(Rect::from_min_size(Pos2::ZERO, vec2(w as f32 / z, hh as f32 / z))),
            time: Some(g.start.elapsed().as_secs_f64()),
            events: std::mem::take(&mut g.events),
            focused: true,
            viewports: std::iter::once((egui::ViewportId::ROOT, egui::ViewportInfo { native_pixels_per_point: Some(z), ..Default::default() })).collect(),
            ..Default::default()
        };
        let app = &mut g.app;
        let mut out = g.ctx.run_ui(input, |ui| app.frame(ui));
        for (id, all) in &out.textures_delta.set { for d in all { g.paint.set(*id, d); } }
        for id in &out.textures_delta.free { g.paint.tex.remove(id); }
        out.textures_delta.clear();
        g.cursor = out.platform_output.cursor_icon;
        let copy: Vec<String> = out.platform_output.commands.iter().filter_map(|c| match c { egui::OutputCommand::CopyText(t) => Some(t.clone()), _ => None }).collect();
        let mut zone = None;
        if g.shown {
            let list = g.ctx.tessellate(out.shapes, out.pixels_per_point);
            zone = g.paint.draw(z, w as usize, hh as usize, list);
            (g.pw, g.ph) = (w, hh);
        }
        let delay = out.viewport_output.get(&egui::ViewportId::ROOT).map(|v| v.repaint_delay).unwrap_or(Duration::MAX);
        (std::mem::take(&mut g.app.out), copy, delay, zone)
    }) else { return vec![] };
    for t in copy { clip_set(h, &t); }
    // Windows ne recopie à l'écran que la partie qui a changé.
    if let Some([left, top, right, bottom]) = zone { unsafe { let _ = InvalidateRect(Some(h), Some(&RECT { left, top, right, bottom }), false); } }
    if delay < Duration::from_secs(60) { soon(h, (delay.as_millis() as u32).max(15)); }
    outs
}

/// WM_PAINT : les pixels déjà prêts partent à l'écran.
pub fn paint(h: HWND) {
    unsafe {
        let mut ps = PAINTSTRUCT::default();
        let dc = BeginPaint(h, &mut ps);
        with(|g| {
            let px = g.paint.image();
            if px.len() != (g.pw * g.ph) as usize || px.is_empty() { return; }
            let bi = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: g.pw, biHeight: -g.ph, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
            SetDIBitsToDevice(dc, 0, 0, g.pw as u32, g.ph as u32, 0, 0, 0, g.ph as u32, px.as_ptr() as *const _, &bi, DIB_RGB_COLORS);
        });
        let _ = EndPaint(h, &ps);
    }
}

/// Choisir des fichiers sur le PC (Windows ouvre sa propre fenêtre).
pub fn pick(h: HWND, images: bool, many: bool) -> Vec<(String, Vec<u8>)> {
    use windows::Win32::UI::Controls::Dialogs::*;
    let mut buf = vec![0u16; 32 * 1024];
    let filter: Vec<u16> = if images { "Images\0*.png;*.jpg;*.jpeg;*.gif;*.webp\0Tous les fichiers\0*.*\0\0" } else { "Tous les fichiers\0*.*\0\0" }.encode_utf16().collect();
    let mut o = OPENFILENAMEW { lStructSize: size_of::<OPENFILENAMEW>() as u32, hwndOwner: h, lpstrFilter: PCWSTR(filter.as_ptr()), lpstrFile: windows::core::PWSTR(buf.as_mut_ptr()), nMaxFile: buf.len() as u32,
        Flags: OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | if many { OFN_ALLOWMULTISELECT } else { OPEN_FILENAME_FLAGS(0) }, ..Default::default() };
    if !unsafe { GetOpenFileNameW(&mut o) }.as_bool() { return vec![]; }
    let parts: Vec<String> = buf.split(|&c| c == 0).take_while(|p| !p.is_empty()).map(String::from_utf16_lossy).collect();
    let paths: Vec<std::path::PathBuf> = match parts.len() { 0 => vec![], 1 => vec![parts[0].clone().into()], _ => parts[1..].iter().map(|n| std::path::Path::new(&parts[0]).join(n)).collect() };
    paths.into_iter().filter_map(|p| { let b = std::fs::read(&p).ok().filter(|b| b.len() <= 25 << 20)?; Some((p.file_name()?.to_string_lossy().into_owned(), b)) }).collect()
}

/// Enregistrer un fichier là où la personne le choisit.
pub fn save(h: HWND, name: &str, bytes: &[u8]) -> bool {
    use windows::Win32::UI::Controls::Dialogs::*;
    let clean: String = name.chars().map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
    let mut buf: Vec<u16> = clean.encode_utf16().collect();
    buf.resize(4096, 0);
    let filter: Vec<u16> = "Tous les fichiers\0*.*\0\0".encode_utf16().collect();
    let mut o = OPENFILENAMEW { lStructSize: size_of::<OPENFILENAMEW>() as u32, hwndOwner: h, lpstrFilter: PCWSTR(filter.as_ptr()), lpstrFile: windows::core::PWSTR(buf.as_mut_ptr()), nMaxFile: buf.len() as u32,
        Flags: OFN_EXPLORER | OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR, ..Default::default() };
    if !unsafe { GetSaveFileNameW(&mut o) }.as_bool() { return false; }
    let n = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    std::fs::write(String::from_utf16_lossy(&buf[..n]), bytes).is_ok()
}
