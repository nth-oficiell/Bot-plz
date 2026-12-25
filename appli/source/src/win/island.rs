//! L'île : une pastille en haut de l'écran avec l'heure, les bots, la musique et les notifs.
//! Dessinée avec Direct2D dans une fenêtre transparente, toujours au-dessus.
use super::{music::{self, Do, Song}, notifs, pc, *};
use std::{sync::{atomic::AtomicBool, mpsc::Sender, OnceLock}, time::{Duration, Instant}};
use windows::core::{Interface, Result};
use windows::Win32::{
    Foundation::COLORREF,
    Graphics::{Direct2D::{Common::*, *}, DirectWrite::*, Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM, Gdi::*, Imaging::*},
    System::{Com::*, LibraryLoader::GetModuleHandleW, SystemInformation::GetLocalTime},
    UI::{Controls::WM_MOUSELEAVE, HiDpi::GetDpiForWindow, Input::KeyboardAndMouse::*, Shell::SHCreateMemStream},
};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mood { Good, Bad, Info }
#[derive(Clone, Debug)]
struct Note { title: String, text: String, mood: Mood }

#[derive(Default)]
struct Model { timer: Option<(Instant, u64)>, bots: Option<(usize, usize, usize)>, song: Option<Song>, tint: Option<[u8; 3]>, song_turn: u32, notes: VecDeque<Note>, missed: usize, mic: bool, cam: bool }

static MODEL: Mutex<Option<Model>> = Mutex::new(None);
static HWND_: AtomicIsize = AtomicIsize::new(0);
static ON: AtomicBool = AtomicBool::new(false);
static FULL: AtomicBool = AtomicBool::new(false);
static PLAY: OnceLock<Sender<Do>> = OnceLock::new();
static OPEN: OnceLock<fn()> = OnceLock::new();
static SETTINGS: OnceLock<fn()> = OnceLock::new();
const WM_CHANGED: u32 = WM_APP + 10;
static ZOOM: AtomicIsize = AtomicIsize::new(100);
static NOTIFS: AtomicBool = AtomicBool::new(true);
static WORDS: AtomicBool = AtomicBool::new(true);
static COVER: AtomicBool = AtomicBool::new(true);
static BLUE: AtomicBool = AtomicBool::new(true);
/// Les couleurs du fond de l'île (haut, bas), choisies dans les réglages.
static THEME: Mutex<([u8; 3], [u8; 3])> = Mutex::new(([44, 38, 78], [14, 12, 28]));

/// Les thèmes de l'île : le nom dans les réglages, puis le haut et le bas du dégradé.
pub fn theme_of(name: &str) -> ([u8; 3], [u8; 3]) {
    match name {
        "violet" => ([96, 58, 186], [34, 18, 78]),
        "ocean" => ([22, 92, 150], [8, 26, 58]),
        "menthe" => ([22, 128, 106], [6, 42, 38]),
        "rose" => ([178, 56, 128], [58, 16, 46]),
        "braise" => ([182, 78, 34], [62, 20, 10]),
        "noir" => ([30, 30, 34], [4, 4, 6]),
        _ => ([44, 38, 78], [14, 12, 28]),
    }
}

/// La couleur moyenne d'une pochette, un peu plus vive, pour teinter l'île.
pub fn cover_tint(bytes: &[u8]) -> Option<[u8; 3]> {
    let i = crate::ui::images::decode(bytes, 24)?;
    let (mut t, mut n) = ([0f32; 3], 0f32);
    for p in i.pixels() {
        let [r, g, b, a] = p.to_array();
        if a < 128 { continue; }
        // Les pixels gris comptent moins : on veut la couleur, pas le noir ou le blanc.
        let (mx, mn) = (r.max(g).max(b) as f32, r.min(g).min(b) as f32);
        let w = 0.15 + (mx - mn) / 255.0;
        t[0] += r as f32 * w; t[1] += g as f32 * w; t[2] += b as f32 * w; n += w;
    }
    if n <= 0.0 { return None; }
    Some(t.map(|c| (c / n).clamp(0.0, 255.0) as u8))
}

/// Ce qu'on peut toucher dans l'île ouverte.
#[derive(Clone, Copy)]
enum Act { Play(Do), Timer(u64), Stop }
const TIMERS: [(u64, &str); 4] = [(5, "5 min"), (10, "10 min"), (25, "25 min"), (60, "1 h")];

fn model<R>(f: impl FnOnce(&mut Model) -> R) -> R { f(MODEL.lock().unwrap().get_or_insert_with(Default::default)) }
fn poke() { let h = HWND(HWND_.load(Ordering::SeqCst) as *mut _); if !h.is_invalid() { unsafe { let _ = PostMessageW(Some(h), WM_CHANGED, WPARAM(0), LPARAM(0)); } } }

pub fn bots(b: Option<(usize, usize, usize)>) { model(|m| m.bots = b); poke(); }
pub fn say(title: &str, text: &str, mood: Mood) {
    if !ON.load(Ordering::SeqCst) { return; }
    model(|m| if FULL.load(Ordering::SeqCst) { m.missed += 1 } else if m.notes.len() < 6 { m.notes.push_back(Note { title: title.into(), text: text.into(), mood }) });
    poke();
}
pub fn enable(on: bool) { ON.store(on, Ordering::SeqCst); if !on { model(|m| m.notes.clear()); } poke(); }

/// Taille de l'île, notifs des autres applis, et leur texte.
pub fn tune(size: &str, notifs: bool, words: bool, theme: &str, cover: bool, blue: bool) {
    *THEME.lock().unwrap() = theme_of(theme);
    COVER.store(cover, Ordering::SeqCst);
    BLUE.store(blue, Ordering::SeqCst);
    poke();
    ZOOM.store(match size { "petite" => 86, "grande" => 122, _ => 100 }, Ordering::SeqCst);
    NOTIFS.store(notifs, Ordering::SeqCst);
    WORDS.store(words, Ordering::SeqCst);
    let h = HWND(HWND_.load(Ordering::SeqCst) as *mut _);
    if !h.is_invalid() { unsafe { let _ = PostMessageW(Some(h), WM_DISPLAYCHANGE, WPARAM(0), LPARAM(0)); } }
}

/// `settings` : le clic droit sur l'île ouvre ses réglages.
pub fn start(on: bool, open: fn(), settings: fn()) {
    ON.store(on, Ordering::SeqCst);
    let _ = OPEN.set(open);
    let _ = SETTINGS.set(settings);
    std::thread::spawn(|| unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        if let Err(e) = run() { let _ = win_log(&format!("île : {e}")); }
    });
    let _ = PLAY.set(music::run(|s| { let t = s.as_ref().and_then(|s| cover_tint(&s.cover)); model(|m| { m.song = s; m.tint = t; m.song_turn += 1; }); poke(); }));
    notifs::run(|a, b| if WORDS.load(Ordering::SeqCst) { say(&a, &b, Mood::Info) } else { say("Nouvelle notif", "", Mood::Info) }, || ON.load(Ordering::SeqCst) && NOTIFS.load(Ordering::SeqCst));
    std::thread::spawn(|| {
        let mut power: Option<(u8, bool)> = None;
        let mut heard: Option<Vec<String>> = None;
        loop {
            std::thread::sleep(Duration::from_millis(1500));
            let full = pc::full_screen();
            if FULL.swap(full, Ordering::SeqCst) != full {
                if !full {
                    let n = model(|m| std::mem::take(&mut m.missed));
                    if n > 0 { say(&if n == 1 { "1 notif pendant le plein écran".into() } else { format!("{n} notifs pendant le plein écran") }, "Elles sont dans le centre de notifs de Windows.", Mood::Info); }
                }
                poke();
            }
            if !ON.load(Ordering::SeqCst) { continue; }
            let (mic, cam) = (pc::mic(), pc::camera());
            if model(|m| { let c = (m.mic, m.cam) != (mic, cam); (m.mic, m.cam) = (mic, cam); c }) { poke(); }
            let now = pc::battery();
            if let (Some((a, was)), Some((b, plug))) = (power, now) {
                if plug && !was { say("En charge", &format!("Batterie à {b} %"), Mood::Good); }
                if !plug && b <= 20 && (a > 20 || was) { say("Batterie faible", &format!("Il reste {b} %"), Mood::Bad); }
            }
            power = now;
            if BLUE.load(Ordering::SeqCst) {
                let now = bluetooth();
                if let Some(was) = &heard {
                    for n in now.iter().filter(|n| !was.contains(n)) { say("Bluetooth connecté", n, Mood::Good); }
                    for n in was.iter().filter(|n| !now.contains(n)) { say("Bluetooth déconnecté", n, Mood::Info); }
                }
                heard = Some(now);
            } else { heard = None; }
        }
    });
}
/// Les appareils Bluetooth connectés en ce moment (casque, écouteurs, manette…).
fn bluetooth() -> Vec<String> {
    use windows::Win32::Devices::Bluetooth::*;
    let p = BLUETOOTH_DEVICE_SEARCH_PARAMS { dwSize: size_of::<BLUETOOTH_DEVICE_SEARCH_PARAMS>() as u32, fReturnConnected: true.into(), ..Default::default() };
    let mut d = BLUETOOTH_DEVICE_INFO { dwSize: size_of::<BLUETOOTH_DEVICE_INFO>() as u32, ..Default::default() };
    let mut out = vec![];
    unsafe {
        let Ok(f) = BluetoothFindFirstDevice(&p, &mut d) else { return out };
        loop {
            if d.fConnected.as_bool() {
                let n = d.szName.iter().position(|&c| c == 0).unwrap_or(d.szName.len());
                let name = String::from_utf16_lossy(&d.szName[..n]);
                if !name.is_empty() && !out.contains(&name) { out.push(name); }
            }
            if BluetoothFindNextDevice(f, &mut d).is_err() { break; }
        }
        let _ = BluetoothFindDeviceClose(f);
    }
    out
}

fn win_log(t: &str) -> std::io::Result<()> { save("ile.txt", t.as_bytes()) }

// ------------------------------------------------------------------ dessin

const W: f32 = 440.0; // la fenêtre garde sa taille, seule la pastille bouge
const H: f32 = 290.0;
const TOP: f32 = 12.0;
const JOURS: [&str; 7] = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS: [&str; 12] = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mode { Small, Note, Big }
#[derive(Clone, Copy, Default)]
struct Spring { x: f32, v: f32 }
impl Spring {
    fn step(&mut self, to: f32, dt: f32) -> bool {
        self.v += ((to - self.x) * 340.0 - self.v * 27.0) * dt;
        self.x += self.v * dt;
        if (to - self.x).abs() < 0.15 && self.v.abs() < 1.0 { self.x = to; self.v = 0.0; return false; }
        true
    }
}

struct Isle {
    h: HWND, dc: HDC, bits: *mut u32, px: (i32, i32), scale: f32,
    rt: ID2D1DCRenderTarget, dw: IDWriteFactory, wic: IWICImagingFactory,
    mode: Mode, w: Spring, t: Spring, fade: f32, hover: bool, note: Option<(Note, Instant)>, last: Instant,
    song: Option<Song>, song_turn: u32, cover: Option<ID2D1Bitmap>, zones: Vec<(D2D_RECT_F, Act)>, beat: f32, shown: bool, minute: u16, look: String,
}
thread_local! { static ISLE: std::cell::RefCell<Option<Isle>> = const { std::cell::RefCell::new(None) }; }

fn color(r: u8, g: u8, b: u8, a: f32) -> D2D1_COLOR_F { D2D1_COLOR_F { r: r as f32 / 255.0, g: g as f32 / 255.0, b: b as f32 / 255.0, a } }
fn white(a: f32) -> D2D1_COLOR_F { color(255, 255, 255, a) }
const fn rect(l: f32, t: f32, r: f32, b: f32) -> D2D_RECT_F { D2D_RECT_F { left: l, top: t, right: r, bottom: b } }
fn round(r: D2D_RECT_F, k: f32) -> D2D1_ROUNDED_RECT { D2D1_ROUNDED_RECT { rect: r, radiusX: k, radiusY: k } }
fn dot(x: f32, y: f32, r: f32) -> D2D1_ELLIPSE { D2D1_ELLIPSE { point: windows_numerics::Vector2 { X: x, Y: y }, radiusX: r, radiusY: r } }

unsafe fn run() -> Result<()> {
    let me = GetModuleHandleW(None)?;
    let class = w!("GlowBotsIle");
    let c = WNDCLASSEXW { cbSize: size_of::<WNDCLASSEXW>() as u32, lpfnWndProc: Some(proc), hInstance: me.into(), lpszClassName: class, hCursor: LoadCursorW(None, IDC_HAND)?, ..Default::default() };
    RegisterClassExW(&c);
    let h = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, class, w!("Île Glow Bots"), WS_POPUP, 0, 0, 10, 10, None, None, Some(me.into()), None)?;
    let f: ID2D1Factory = D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)?;
    let p = D2D1_RENDER_TARGET_PROPERTIES { r#type: D2D1_RENDER_TARGET_TYPE_SOFTWARE, pixelFormat: D2D1_PIXEL_FORMAT { format: DXGI_FORMAT_B8G8R8A8_UNORM, alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED }, dpiX: 96.0, dpiY: 96.0, ..Default::default() };
    let rt = f.CreateDCRenderTarget(&p)?;
    rt.SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
    let dw: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
    let wic: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
    let mut i = Isle { h, dc: CreateCompatibleDC(None), bits: std::ptr::null_mut(), px: (0, 0), scale: 1.0, rt, dw, wic, mode: Mode::Small, w: Spring { x: 90.0, v: 0.0 }, t: Spring { x: 34.0, v: 0.0 }, fade: 0.0, hover: false, note: None, last: Instant::now(), song: None, song_turn: 0, cover: None, zones: vec![], beat: 0.0, shown: false, minute: 99, look: String::new() };
    i.place()?;
    ISLE.with(|x| *x.borrow_mut() = Some(i));
    HWND_.store(h.0 as isize, Ordering::SeqCst);
    SetTimer(Some(h), 1, 250, None);
    let _ = PostMessageW(Some(h), WM_CHANGED, WPARAM(0), LPARAM(0));
    let mut m = MSG::default();
    while GetMessageW(&mut m, None, 0, 0).as_bool() { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
    Ok(())
}

unsafe extern "system" fn proc(h: HWND, m: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    let with = |f: &mut dyn FnMut(&mut Isle)| ISLE.with(|x| if let Ok(mut b) = x.try_borrow_mut() { if let Some(i) = b.as_mut() { f(i) } });
    match m {
        WM_CHANGED | WM_TIMER => { with(&mut |i| i.tick()); LRESULT(0) }
        WM_MOUSEMOVE => {
            with(&mut |i| if !i.hover {
                i.hover = true;
                let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: h, dwHoverTime: 0 };
                let _ = TrackMouseEvent(&mut t);
                i.tick();
            });
            LRESULT(0)
        }
        WM_MOUSELEAVE => { with(&mut |i| { i.hover = false; i.tick(); }); LRESULT(0) }
        WM_LBUTTONUP => {
            let (x, y) = ((lp.0 & 0xffff) as i16 as f32, (lp.0 >> 16 & 0xffff) as i16 as f32);
            let mut act = None;
            with(&mut |i| { let (x, y) = (x / i.scale, y / i.scale); act = i.zones.iter().find(|(r, _)| x >= r.left && x <= r.right && y >= r.top && y <= r.bottom).map(|(_, d)| *d); });
            match act {
                Some(Act::Play(d)) => if let Some(p) = PLAY.get() { let _ = p.send(d); },
                Some(Act::Timer(m)) => { model(|x| x.timer = Some((Instant::now() + Duration::from_secs(m * 60), m))); with(&mut |i| i.tick()); }
                Some(Act::Stop) => { model(|x| x.timer = None); with(&mut |i| i.tick()); }
                None => if let Some(o) = OPEN.get() { o() },
            }
            LRESULT(0)
        }
        WM_RBUTTONUP => { if let Some(o) = SETTINGS.get() { o() } LRESULT(0) }
        WM_MOUSEACTIVATE => LRESULT(MA_NOACTIVATE as isize),
        WM_DISPLAYCHANGE | WM_DPICHANGED | WM_SETTINGCHANGE => { with(&mut |i| { let _ = i.place(); i.minute = 99; i.tick(); }); LRESULT(0) }
        _ => DefWindowProcW(h, m, wp, lp),
    }
}

impl Isle {
    /// Au milieu, en haut de l'écran principal, à la bonne échelle.
    unsafe fn place(&mut self) -> Result<()> {
        let mut mi = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let mon = MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY);
        let _ = GetMonitorInfoW(mon, &mut mi);
        let _ = SetWindowPos(self.h, None, mi.rcMonitor.left, mi.rcMonitor.top, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        self.scale = GetDpiForWindow(self.h).max(96) as f32 / 96.0 * ZOOM.load(Ordering::SeqCst) as f32 / 100.0;
        let px = ((W * self.scale) as i32, (H * self.scale) as i32);
        if px != self.px {
            let bi = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: px.0, biHeight: -px.1, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
            let mut bits = std::ptr::null_mut();
            let b = CreateDIBSection(Some(self.dc), &bi, DIB_RGB_COLORS, &mut bits, None, 0)?;
            let old = SelectObject(self.dc, b.into());
            if !self.bits.is_null() { let _ = DeleteObject(old); }
            self.bits = bits as *mut u32;
            self.px = px;
        }
        let x = (mi.rcMonitor.left + mi.rcMonitor.right - px.0) / 2;
        SetWindowPos(self.h, Some(HWND_TOPMOST), x, mi.rcMonitor.top, px.0, px.1, SWP_NOACTIVATE)
    }

    unsafe fn tick(&mut self) {
        if let Some((end, m)) = model(|x| x.timer) {
            if Instant::now() >= end {
                model(|x| x.timer = None);
                let t = match m { 60 => "1 heure est passée".into(), 1 => "1 minute est passée".into(), m => format!("{m} minutes sont passées") };
                say("Minuteur terminé", &t, Mood::Good);
                let _ = windows::Win32::System::Diagnostics::Debug::MessageBeep(MB_ICONINFORMATION);
            }
        }
        let want = ON.load(Ordering::SeqCst) && !FULL.load(Ordering::SeqCst);
        if want != self.shown { self.shown = want; let _ = ShowWindow(self.h, if want { SW_SHOWNOACTIVATE } else { SW_HIDE }); self.minute = 99; }
        if !want { SetTimer(Some(self.h), 1, 1000, None); return; }

        let turn = model(|m| m.song_turn);
        if turn != self.song_turn {
            self.song_turn = turn;
            let s = model(|m| m.song.clone());
            if s.as_ref().map(|s| &s.cover) != self.song.as_ref().map(|s| &s.cover) || self.cover.is_none() { self.cover = s.as_ref().and_then(|s| self.picture(&s.cover).ok()); }
            self.song = s;
            self.minute = 99;
        }
        if self.note.as_ref().is_some_and(|(_, t)| t.elapsed() > Duration::from_millis(5200)) && !self.hover { self.note = None; }
        if self.note.is_none() { self.note = model(|m| m.notes.pop_front()).map(|n| (n, Instant::now())); }

        let mode = if self.note.is_some() { Mode::Note } else if self.hover { Mode::Big } else { Mode::Small };
        if mode != self.mode { self.mode = mode; self.fade = 0.0; }
        let (w, t) = self.wanted();
        let dt = self.last.elapsed().as_secs_f32().min(0.033);
        self.last = Instant::now();
        let mut moving = false;
        for _ in 0..4 { moving |= self.w.step(w, dt / 4.0) | self.t.step(t, dt / 4.0); }
        if self.fade < 1.0 { self.fade = (self.fade + dt * 5.5).min(1.0); moving = true; }
        let playing = self.song.as_ref().is_some_and(|s| s.playing) && self.mode != Mode::Note;
        if playing { self.beat += dt; }
        let st = GetLocalTime();
        // Rien n'a changé : on ne redessine pas, l'île ne coûte presque rien au repos.
        let look = format!("{:?}{:?}{:?}{:?}{}", self.small_text(), Self::left(), self.mode, model(|m| (m.bots, m.mic, m.cam)), self.song_turn);
        if moving || playing || self.minute != st.wMinute || look != self.look {
            if self.draw(&st).is_err() { let _ = win_log("dessin impossible"); }
            self.look = look;
            self.minute = st.wMinute;
        }
        // 60 images par seconde seulement quand ça bouge.
        SetTimer(Some(self.h), 1, if moving { 15 } else if playing { 50 } else { 250 }, None);
    }

    fn small_text(&self) -> (String, String) {
        let st = unsafe { GetLocalTime() };
        (format!("{:02}:{:02}", st.wHour, st.wMinute), model(|m| m.bots).map(|(u, n, _)| format!("{u}/{n}")).unwrap_or_default())
    }
    /// Le temps qui reste au minuteur : « 4:59 ».
    fn left() -> Option<String> {
        let (end, _) = model(|x| x.timer)?;
        let s = (end.saturating_duration_since(Instant::now()).as_millis() as u64).div_ceil(1000);
        Some(if s >= 3600 { format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60) } else { format!("{}:{:02}", s / 60, s % 60) })
    }
    unsafe fn wanted(&self) -> (f32, f32) {
        match self.mode {
            Mode::Note => (370.0, 66.0),
            Mode::Big => (384.0, 142.0 + if model(|m| m.bots.is_some()) { 30.0 } else { 0.0 } + if self.song.is_some() { 84.0 } else { 0.0 }),
            Mode::Small => {
                let (clock, bots) = self.small_text();
                let mut w = 30.0 + self.width(&clock, 15.0, true);
                if !bots.is_empty() { w += 28.0 + self.width(&bots, 14.0, true); }
                if let Some(t) = Self::left() { w += 14.0 + self.width(&t, 14.0, true); }
                if self.song.as_ref().is_some_and(|s| s.playing) { w += 62.0; }
                w += model(|m| m.mic as u8 as f32 + m.cam as u8 as f32) * 13.0;
                (w, 34.0)
            }
        }
    }

    unsafe fn layout(&self, t: &str, size: f32, bold: bool, w: f32) -> Result<IDWriteTextLayout> {
        let f = self.dw.CreateTextFormat(w!("Segoe UI Variable Display"), None, if bold { DWRITE_FONT_WEIGHT_SEMI_BOLD } else { DWRITE_FONT_WEIGHT_NORMAL }, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, size, w!("fr-fr"))?;
        f.SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP)?;
        let dots = self.dw.CreateEllipsisTrimmingSign(&f)?;
        f.SetTrimming(&DWRITE_TRIMMING { granularity: DWRITE_TRIMMING_GRANULARITY_CHARACTER, ..Default::default() }, &dots)?;
        let u: Vec<u16> = t.encode_utf16().collect();
        self.dw.CreateTextLayout(&u, &f, w, size * 1.6)
    }
    unsafe fn width(&self, t: &str, size: f32, bold: bool) -> f32 {
        let mut m = DWRITE_TEXT_METRICS::default();
        self.layout(t, size, bold, 2000.0).and_then(|l| l.GetMetrics(&mut m)).map(|_| m.widthIncludingTrailingWhitespace).unwrap_or(40.0)
    }
    /// Écrit, centré en hauteur sur `y`.
    unsafe fn text(&self, t: &str, x: f32, y: f32, w: f32, size: f32, bold: bool, c: D2D1_COLOR_F) -> Result<()> {
        let l = self.layout(t, size, bold, w)?;
        l.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER)?;
        let b = self.brush(c)?;
        self.rt.DrawTextLayout(windows_numerics::Vector2 { X: x, Y: y - size * 0.8 }, &l, &b, D2D1_DRAW_TEXT_OPTIONS_CLIP | D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT);
        Ok(())
    }
    unsafe fn brush(&self, c: D2D1_COLOR_F) -> Result<ID2D1SolidColorBrush> { self.rt.CreateSolidColorBrush(&c, None) }
    unsafe fn shade(&self, y0: f32, y1: f32, stops: &[(f32, D2D1_COLOR_F)]) -> Result<ID2D1LinearGradientBrush> {
        let s: Vec<_> = stops.iter().map(|(p, c)| D2D1_GRADIENT_STOP { position: *p, color: *c }).collect();
        let g = self.rt.CreateGradientStopCollection(&s, D2D1_GAMMA_2_2, D2D1_EXTEND_MODE_CLAMP)?;
        self.rt.CreateLinearGradientBrush(&D2D1_LINEAR_GRADIENT_BRUSH_PROPERTIES { startPoint: windows_numerics::Vector2 { X: 0.0, Y: y0 }, endPoint: windows_numerics::Vector2 { X: 0.0, Y: y1 } }, None, &g)
    }

    unsafe fn picture(&self, bytes: &[u8]) -> Result<ID2D1Bitmap> {
        if bytes.is_empty() { return Err(E_FAIL.into()); }
        let s = SHCreateMemStream(Some(bytes)).ok_or(E_OUTOFMEMORY)?;
        let d = self.wic.CreateDecoderFromStream(&s, std::ptr::null(), WICDecodeMetadataCacheOnLoad)?;
        let z = self.wic.CreateBitmapScaler()?;
        z.Initialize(&d.GetFrame(0)?, 144, 144, WICBitmapInterpolationModeFant)?;
        let c = self.wic.CreateFormatConverter()?;
        c.Initialize(&z, &GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone, None, 0.0, WICBitmapPaletteTypeCustom)?;
        self.rt.CreateBitmapFromWicBitmap(&c.cast::<IWICBitmapSource>()?, None)
    }

    unsafe fn draw(&mut self, st: &SYSTEMTIME) -> Result<()> {
        let all = RECT { left: 0, top: 0, right: self.px.0, bottom: self.px.1 };
        self.rt.BindDC(self.dc, &all)?;
        self.rt.BeginDraw();
        self.rt.Clear(Some(&color(0, 0, 0, 0.0)));
        self.rt.SetTransform(&windows_numerics::Matrix3x2 { M11: self.scale, M12: 0.0, M21: 0.0, M22: self.scale, M31: 0.0, M32: 0.0 });
        self.zones.clear();
        let (w, t) = (self.w.x, self.t.x);
        let r = rect((W - w) / 2.0, TOP, (W + w) / 2.0, TOP + t);
        let k = (t / 2.0).min(28.0);
        let inside = self.paint(r, k, st);
        let end = self.rt.EndDraw(None, None);
        inside?;
        end?;
        #[cfg(debug_assertions)]
        if let Some(p) = std::env::var_os("GLOW_IMAGE") { let _ = std::fs::write(p, std::slice::from_raw_parts(self.bits as *const u8, (self.px.0 * self.px.1 * 4) as usize)); }
        let size = SIZE { cx: self.px.0, cy: self.px.1 };
        let zero = POINT::default();
        let blend = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, BlendFlags: 0, SourceConstantAlpha: 255, AlphaFormat: AC_SRC_ALPHA as u8 };
        UpdateLayeredWindow(self.h, None, None, Some(&size), Some(self.dc), Some(&zero), COLORREF(0), Some(&blend), ULW_ALPHA)
    }

    unsafe fn paint(&mut self, r: D2D_RECT_F, k: f32, st: &SYSTEMTIME) -> Result<()> {
        // Ombre douce, puis le verre : fond sombre un peu transparent, bord assombri, reflet vif en haut.
        for i in (1..=9).rev() {
            let e = i as f32;
            self.rt.FillRoundedRectangle(&round(rect(r.left - e, r.top - e * 0.5, r.right + e, r.bottom + e + 2.0), k + e), &self.brush(color(0, 0, 0, 0.026))?);
        }
        // Le bord est un fond un peu plus grand, pas un trait : même rendu partout.
        let grow = |e: f32| round(rect(r.left - e, r.top - e, r.right + e, r.bottom + e), k + e);
        self.rt.FillRoundedRectangle(&grow(0.8), &self.brush(color(0, 0, 0, 0.45))?);
        self.rt.FillRoundedRectangle(&grow(0.0), &self.shade(r.top, r.bottom, &[(0.0, white(0.66)), (0.35, white(0.20)), (0.75, white(0.12)), (1.0, white(0.34))])?);
        let (mut top, mut low) = *THEME.lock().unwrap();
        // La pochette en cours teinte l'île, si c'est demandé.
        if COVER.load(Ordering::SeqCst) && self.song.as_ref().is_some_and(|s| s.playing) {
            if let Some(t) = model(|m| m.tint) { top = t.map(|c| (c as f32 * 0.62) as u8); low = t.map(|c| (c as f32 * 0.18) as u8); }
        }
        let mid = [0, 1, 2].map(|i| ((top[i] as u16 + low[i] as u16) / 2) as u8);
        self.rt.FillRoundedRectangle(&grow(-1.0), &self.shade(r.top, r.bottom, &[(0.0, color(top[0], top[1], top[2], 0.95)), (0.5, color(mid[0], mid[1], mid[2], 0.96)), (1.0, color(low[0], low[1], low[2], 0.97))])?);

        self.rt.PushAxisAlignedClip(&r, D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
        let done = match self.mode { Mode::Small => self.small(r), Mode::Note => self.note(r), Mode::Big => self.big(r, st) };
        self.rt.PopAxisAlignedClip();
        done
    }

    fn bots_color(b: (usize, usize, usize)) -> D2D1_COLOR_F { if b.2 > 0 { color(255, 122, 115, 1.0) } else { color(92, 230, 140, 1.0) } }

    unsafe fn cover(&self, r: D2D_RECT_F, k: f32, a: f32) -> Result<()> {
        match &self.cover {
            Some(b) => {
                let z = (r.right - r.left) / b.GetSize().width;
                let p = D2D1_BRUSH_PROPERTIES { opacity: a, transform: windows_numerics::Matrix3x2 { M11: z, M12: 0.0, M21: 0.0, M22: z, M31: r.left, M32: r.top } };
                let br = self.rt.CreateBitmapBrush(b, None, Some(&p))?;
                self.rt.FillRoundedRectangle(&round(r, k), &br);
            }
            None => {
                self.rt.FillRoundedRectangle(&round(r, k), &self.brush(color(139, 124, 255, 0.9 * a))?);
                let s = (r.right - r.left) * 0.5;
                self.text("♪", r.left + s * 0.62, (r.top + r.bottom) / 2.0, s * 2.0, s, true, white(a))?;
            }
        }
        Ok(())
    }
    unsafe fn bars(&self, x: f32, y: f32, a: f32) -> Result<()> {
        let b = self.brush(color(179, 166, 255, a))?;
        for i in 0..4 {
            let p = self.beat * (7.0 + i as f32 * 1.7) + i as f32 * 1.3;
            let h = 3.0 + (p.sin() * 0.5 + 0.5) * 9.0;
            self.rt.FillRoundedRectangle(&round(rect(x + i as f32 * 5.0, y - h / 2.0, x + i as f32 * 5.0 + 3.0, y + h / 2.0), 1.5), &b);
        }
        Ok(())
    }

    unsafe fn small(&self, r: D2D_RECT_F) -> Result<()> {
        let (a, y) = (self.fade, (r.top + r.bottom) / 2.0);
        let (clock, bots) = self.small_text();
        let mut x = r.left + 15.0;
        let playing = self.song.as_ref().is_some_and(|s| s.playing);
        if playing { self.cover(rect(r.left + 7.0, y - 11.0, r.left + 29.0, y + 11.0), 7.0, a)?; x += 23.0; }
        self.text(&clock, x, y, 200.0, 15.0, true, white(a))?;
        x += self.width(&clock, 15.0, true) + 12.0;
        if let Some(b) = model(|m| m.bots) {
            let mut c = Self::bots_color(b);
            c.a *= a;
            self.rt.FillEllipse(&dot(x + 4.0, y, 4.0), &self.brush(c)?);
            self.text(&bots, x + 14.0, y, 200.0, 14.0, true, c)?;
            x += 16.0 + self.width(&bots, 14.0, true) + 8.0;
        }
        if let Some(t) = Self::left() { self.text(&t, x, y, 200.0, 14.0, true, color(255, 176, 64, a))?; x += 14.0 + self.width(&t, 14.0, true); }
        if playing { self.bars(x, y, a)?; x += 27.0; }
        let (mic, cam) = model(|m| (m.mic, m.cam));
        if mic { self.rt.FillEllipse(&dot(x + 4.0, y, 3.5), &self.brush(color(255, 159, 10, a))?); x += 13.0; }
        if cam { self.rt.FillEllipse(&dot(x + 4.0, y, 3.5), &self.brush(color(48, 209, 88, a))?); }
        Ok(())
    }

    unsafe fn note(&self, r: D2D_RECT_F) -> Result<()> {
        let Some((n, _)) = &self.note else { return Ok(()) };
        let (a, y) = (self.fade, (r.top + r.bottom) / 2.0);
        let (c, mark) = match n.mood { Mood::Good => (color(48, 209, 88, a), "✓"), Mood::Bad => (color(255, 90, 82, a), "!"), Mood::Info => (color(122, 104, 240, a), "•") };
        self.rt.FillEllipse(&dot(r.left + 35.0, y, 19.0), &self.brush(c)?);
        let mw = self.width(mark, 20.0, true);
        self.text(mark, r.left + 35.0 - mw / 2.0, y, 40.0, 20.0, true, white(a))?;
        let w = r.right - r.left - 86.0;
        if w < 10.0 { return Ok(()); }
        if n.text.is_empty() { return self.text(&n.title, r.left + 66.0, y, w, 15.0, true, white(a)); }
        self.text(&n.title, r.left + 66.0, y - 10.0, w, 15.0, true, white(a))?;
        self.text(&n.text, r.left + 66.0, y + 11.0, w, 13.0, false, white(0.82 * a))
    }

    unsafe fn big(&mut self, r: D2D_RECT_F, st: &SYSTEMTIME) -> Result<()> {
        let a = self.fade;
        let w = r.right - r.left - 44.0;
        if w < 60.0 { return Ok(()); }
        let x = r.left + 22.0;
        self.text(&format!("{:02}:{:02}", st.wHour, st.wMinute), x, r.top + 34.0, w, 38.0, true, white(a))?;
        let day = format!("{} {}{} {}", JOURS[st.wDayOfWeek as usize % 7], st.wDay, if st.wDay == 1 { "er" } else { "" }, MOIS[(st.wMonth as usize).saturating_sub(1) % 12]);
        self.text(&day, x, r.top + 70.0, w, 14.0, false, white(0.82 * a))?;
        let mut y = r.top + 98.0;
        if let Some(b) = model(|m| m.bots) {
            let mut c = Self::bots_color(b);
            c.a *= a;
            self.rt.FillEllipse(&dot(x + 5.0, y + 5.0, 5.0), &self.brush(c)?);
            let t = match b.2 { 0 => format!("{} bot{} en ligne sur {}", b.0, if b.0 > 1 { "s" } else { "" }, b.1), 1 => format!("1 bot est tombé, {} en ligne sur {}", b.0, b.1), n => format!("{n} bots sont tombés, {} en ligne sur {}", b.0, b.1) };
            self.text(&t, x + 18.0, y + 5.0, w - 18.0, 14.0, true, white(a))?;
            y += 30.0;
        }
        // Le minuteur : une durée à toucher, ou le temps qui reste.
        let mut chip = |t: &str, l: f32, wide: f32, on: D2D1_COLOR_F, act: Act| -> Result<()> {
            let z = rect(l, y, l + wide, y + 32.0);
            self.rt.FillRoundedRectangle(&round(z, 16.0), &self.brush(white(0.24 * a))?);
            self.rt.FillRoundedRectangle(&round(rect(z.left + 0.8, z.top + 0.8, z.right - 0.8, z.bottom - 0.8), 15.2), &self.brush(color(54, 48, 92, 0.95 * a))?);
            self.text(t, l + (wide - self.width(t, 13.5, true)) / 2.0, y + 16.0, wide, 13.5, true, on)?;
            self.zones.push((z, act));
            Ok(())
        };
        if let Some(t) = Self::left() {
            chip("Arrêter", r.right - 22.0 - 92.0, 92.0, white(a), Act::Stop)?;
            self.text("Minuteur", x, y + 16.0, 90.0, 14.0, false, white(0.82 * a))?;
            self.text(&t, x + 76.0, y + 16.0, 120.0, 20.0, true, color(255, 176, 64, a))?;
        } else {
            for (i, (m, t)) in TIMERS.iter().enumerate() { chip(t, x + i as f32 * 86.5, 80.0, white(a), Act::Timer(*m))?; }
        }
        y += 44.0;
        if let Some(s) = self.song.clone() {
            self.rt.FillRoundedRectangle(&round(rect(r.left + 12.0, y, r.right - 12.0, y + 72.0), 18.0), &self.brush(white(0.09 * a))?);
            self.cover(rect(r.left + 21.0, y + 9.0, r.left + 75.0, y + 63.0), 12.0, a)?;
            let tw = w - 184.0;
            self.text(&s.title, r.left + 86.0, y + 26.0, tw, 14.0, true, white(a))?;
            self.text(&s.artist, r.left + 86.0, y + 47.0, tw, 13.0, false, white(0.78 * a))?;
            let f = self.brush(white(a))?;
            for (i, d) in [Do::Prev, Do::Toggle, Do::Next].into_iter().enumerate() {
                let cx = r.right - 122.0 + i as f32 * 38.0;
                let cy = y + 36.0;
                self.zones.push((rect(cx - 17.0, cy - 20.0, cx + 17.0, cy + 20.0), Act::Play(d)));
                match i {
                    1 if s.playing => for o in [-6.0, 2.0] { self.rt.FillRoundedRectangle(&round(rect(cx + o, cy - 9.0, cx + o + 4.5, cy + 9.0), 1.5), &f); },
                    1 => self.triangle(cx - 6.0, cy, 14.0, 9.0, &f)?,
                    _ => { let s = if i == 0 { -1.0 } else { 1.0 }; self.triangle(cx - 9.0 * s, cy, 9.0 * s, 6.5, &f)?; self.triangle(cx, cy, 9.0 * s, 6.5, &f)?; }
                }
            }
        }
        Ok(())
    }
    unsafe fn triangle(&self, x: f32, y: f32, w: f32, h: f32, b: &ID2D1SolidColorBrush) -> Result<()> {
        let g = self.rt.GetFactory()?.CreatePathGeometry()?;
        let s = g.Open()?;
        s.BeginFigure(windows_numerics::Vector2 { X: x, Y: y - h }, D2D1_FIGURE_BEGIN_FILLED);
        s.AddLine(windows_numerics::Vector2 { X: x + w, Y: y });
        s.AddLine(windows_numerics::Vector2 { X: x, Y: y + h });
        s.EndFigure(D2D1_FIGURE_END_CLOSED);
        s.Close()?;
        self.rt.FillGeometry(&g, b, None);
        Ok(())
    }
}
