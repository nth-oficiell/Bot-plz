pub mod bridge;
pub mod island;
pub mod music;
pub mod net;
pub mod notifs;
pub mod pc;
pub mod presence;
pub mod shell;
pub mod signin;
pub mod tray;
pub mod updater;
pub mod gui;

use std::{collections::VecDeque, path::PathBuf, sync::{atomic::{AtomicIsize, Ordering}, Mutex}};
use windows::Win32::{Foundation::*, UI::{Shell::ShellExecuteW, WindowsAndMessaging::*}};
use windows::core::{HSTRING, PCWSTR, w};
use crate::app::{alerts::{Alert, Bot}, update::Offer};

pub const WM_EVENT: u32 = WM_APP + 1;
pub const WM_TRAY: u32 = WM_APP + 2;
pub const WM_SHOW: u32 = WM_APP + 3;
/// L'installateur demande de fermer (0x8004, écrit aussi dans installe.nsi).
pub const WM_QUITTER: u32 = WM_APP + 4;

/// Ce que les fils de travail racontent à la fenêtre.
pub enum Event {
    Reply(u64, net::Reply),
    Logged(String),
    LoginError(String),
    Panel(String),
    PanelError(String),
    Pulse { bots: Vec<Bot>, alerts: Vec<Alert>, fallen: usize },
    LoggedOut,
    Update(Offer),
    NoUpdate(String),
    Ready(PathBuf, Offer, bool),
    Say(String, bool),
    Icon(String),
    Logo(Vec<u8>),
    Image(String, Option<egui::ColorImage>),
}

static UI: AtomicIsize = AtomicIsize::new(0);
static QUEUE: Mutex<VecDeque<Event>> = Mutex::new(VecDeque::new());

pub fn set_ui(h: HWND) { UI.store(h.0 as isize, Ordering::SeqCst); }
pub fn send(e: Event) {
    QUEUE.lock().unwrap().push_back(e);
    let h = HWND(UI.load(Ordering::SeqCst) as *mut _);
    if !h.is_invalid() { unsafe { let _ = PostMessageW(Some(h), WM_EVENT, WPARAM(0), LPARAM(0)); } }
}
pub fn next() -> Option<Event> { QUEUE.lock().unwrap().pop_front() }

pub fn data() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let d = base.join("Glow Bots");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Remplace un fichier d'un coup : une coupure ne laisse jamais un fichier à moitié écrit.
pub fn save(name: &str, bytes: &[u8]) -> std::io::Result<()> {
    let to = data().join(name);
    let tmp = data().join(format!("{name}.tmp"));
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(tmp, to)
}

pub fn now_ms() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

/// Ouvre une adresse dans le navigateur. Rien d'autre qu'un site : jamais un programme.
pub fn open_url(url: &str) {
    if !(url.starts_with("http://") || url.starts_with("https://")) { return; }
    let u = HSTRING::from(url);
    unsafe { ShellExecuteW(None, w!("open"), &u, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL); }
}

pub fn random<const N: usize>() -> [u8; N] {
    use windows::Win32::Security::Cryptography::*;
    let mut b = [0u8; N];
    let r = unsafe { BCryptGenRandom(None, &mut b, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    assert!(r.is_ok(), "pas de hasard sûr sur ce PC");
    b
}

/// Depuis un autre fil : ramène la fenêtre devant.
/// Ouvre la fenêtre sur les réglages de l'appli (là où est l'île).
pub fn send_settings() {
    let h = HWND(UI.load(Ordering::SeqCst) as *mut _);
    if !h.is_invalid() { unsafe { let _ = PostMessageW(Some(h), WM_SHOW, WPARAM(1), LPARAM(0)); } }
}
pub fn send_show() {
    let h = HWND(UI.load(Ordering::SeqCst) as *mut _);
    if !h.is_invalid() { unsafe { let _ = PostMessageW(Some(h), WM_SHOW, WPARAM(0), LPARAM(0)); } }
}
