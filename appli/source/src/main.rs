#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(windows))]
fn main() { eprintln!("Glow Bots est une appli Windows."); }

#[cfg(windows)]
fn main() { desk::main() }

#[cfg(windows)]
mod desk {
    use glow::{app::{alerts::{Bot, Watch}, route, settings::{clean_panel, Settings}, update::Offer}, win::{self, *}, VERSION};
    use serde_json::Value;
    use std::{cell::RefCell, path::PathBuf, sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex}, time::Duration};
    use windows::core::{w, PCWSTR};
    use windows::Win32::{Foundation::*, Graphics::Gdi::*, System::{Com::*, LibraryLoader::*, Threading::*}, UI::{HiDpi::*, Shell::*, WindowsAndMessaging::*}};

    const CLASS: PCWSTR = w!("GlowBotsFenetre");
    const T_LOOK: usize = 1;
    const T_IDLE: usize = 2;

    #[derive(Default)]
    struct App {
        s: Settings,
        token: String,
        hwnd: HWND,
        ready: bool,
        hash: String,
        since: i64,
        bots: Option<Vec<Bot>>,
        fallen: usize,
        offer: Option<Offer>,
        fetching: bool,
        jump: Option<i64>,
        fresh: bool,
        failed: bool,
        discord: String,
        icon: String,
        log: Vec<String>,
        update: String,
        alert: String,
        taskbar: u32,
    }

    thread_local! { static APP: RefCell<App> = RefCell::new(App::default()); }
    /// Emprunt court : ne jamais appeler Windows dedans avec quelque chose qui redonne la main à la fenêtre.
    fn with<R>(f: impl FnOnce(&mut App) -> R) -> R { APP.with(|a| f(&mut a.borrow_mut())) }
    fn hwnd() -> HWND { with(|a| a.hwnd) }
    /// Parler à l'interface, puis la redessiner.
    fn ui(f: impl FnOnce(&mut glow::ui::App)) { gui::app(f); gui::soon(hwnd(), 1); }

    /// Ce que le relevé des bots lit depuis son fil : adresse, session, alertes.
    type Shared = Arc<Mutex<(String, String)>>;
    static LINK: Mutex<Option<Shared>> = Mutex::new(None);
    static EPOCH: AtomicU64 = AtomicU64::new(0);
    fn share() {
        let v = with(|a| (a.s.panel.clone(), a.token.clone()));
        if let Some(l) = LINK.lock().unwrap().as_ref() { *l.lock().unwrap() = v; }
        EPOCH.fetch_add(1, Ordering::SeqCst);
    }

    fn keep() { let t = with(|a| a.s.text()); let _ = win::save("reglages.json", t.as_bytes()); }

    fn report(problem: Option<String>) {
        let t = with(|a| {
            if let Some(p) = problem { a.log.push(p); let n = a.log.len(); if n > 20 { a.log.drain(..n - 20); } }
            let b = a.bots.as_ref().map(|b| format!("{} sur {}, {} tombé(s)", b.iter().filter(|b| b.up()).count(), b.len(), a.fallen)).unwrap_or("pas encore de nouvelles".into());
            format!("Glow Bots {VERSION}\r\nPage : {}\r\nPanel : {}\r\nConnecté : {}\r\nStatut Discord : {} (voulu : {})\r\nÎle voulue : {}\r\nMise à jour : {}\r\nBots : {b}\r\nDernière alerte : {}\r\n{}",
                if a.ready { "ouverte" } else { "pas ouverte" }, a.s.panel, !a.token.is_empty(), presence::said(), a.s.on("statut"), a.s.on("ile"), if a.update.is_empty() { "pas encore cherchée" } else { &a.update }, a.alert,
                a.log.iter().map(|p| format!("Problème : {p}\r\n")).collect::<String>())
        });
        let to = std::env::current_exe().ok().and_then(|p| p.parent().map(PathBuf::from)).filter(|_| updater::installed()).unwrap_or_else(win::data);
        let _ = std::fs::write(to.join("Glow Bots - rapport.txt"), t);
    }


    fn status() {
        let w = with(|a| {
            let on = a.s.on("statut") && !a.token.is_empty() && a.since > 0;
            presence::Want { on, app: a.discord.clone(), icon: a.icon.clone(), text: if a.s.on("statut_page") { route::activity(&a.hash).into() } else { String::new() }, since: if a.s.on("statut_temps") { a.since } else { 0 }, button: a.s.on("statut_bouton") }
        });
        presence::set(w);
    }

    fn find_app_id() {
        let (panel, _) = with(|a| (a.s.panel.clone(), ()));
        std::thread::spawn(move || {
            if let Ok(r) = net::request("GET", &panel, "/api/state", &[], &[], 20) {
                let v: Value = serde_json::from_slice(&r.body).unwrap_or_default();
                // L'icône du serveur, pour l'image du statut Discord (seulement une image de Discord).
                if let Some(u) = v["serverIcon"].as_str().filter(|u| u.starts_with("https://cdn.discordapp.com/")) { win::send(Event::Icon(u.into())); }
                if let Some(id) = v["info"]["appId"].as_str().filter(|t| t.len() >= 17 && t.bytes().all(|b| b.is_ascii_digit())) { win::send(Event::Say(id.into(), false)); }
            }
        });
    }

    // Le logo du serveur devient l'icône de la fenêtre, de la barre des tâches et près de l'heure.
    fn fetch_logo(u: String) {
        std::thread::spawn(move || {
            let Some(path) = u.strip_prefix("https://cdn.discordapp.com") else { return };
            let path = format!("{}?size=256", path.split('?').next().unwrap_or(path));
            if let Ok(r) = net::request("GET", "https://cdn.discordapp.com", &path, &[], &[], 20) {
                if r.status == 200 && !r.body.is_empty() { win::send(Event::Logo(r.body)); }
            }
        });
    }
    fn put_icons(h: HWND) {
        unsafe {
            SendMessageW(h, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(tray::icon(h, true).0 as isize)));
            SendMessageW(h, WM_SETICON, Some(WPARAM(ICON_SMALL as usize)), Some(LPARAM(tray::icon(h, false).0 as isize)));
        }
        tray::add(h, tray::icon(h, false), "Glow Bots");
    }

    fn visible() -> bool { let h = hwnd(); unsafe { IsWindowVisible(h).as_bool() && !IsIconic(h).as_bool() } }

    fn show() {
        let h = hwnd();
        unsafe {
            let _ = ShowWindow(h, if IsIconic(h).as_bool() { SW_RESTORE } else { SW_SHOW });
            let _ = SetForegroundWindow(h);
        }
        with(|a| if a.since == 0 { a.since = win::now_ms() });
        gui::shown(true);
        gui::soon(h, 1);
        unsafe { let _ = windows::Win32::UI::Input::KeyboardAndMouse::SetFocus(Some(h)); }
        status();
    }
    fn hide() {
        let h = hwnd();
        gui::shown(false);
        unsafe { let _ = ShowWindow(h, SW_HIDE); }
        with(|a| a.since = 0);
        status();
    }

    fn open_bot(id: i64) {
        show();
        ui(|u| u.go(glow::ui::Route::bot(id, "apercu")));
    }


    /// Démarrer, arrêter, redémarrer depuis le menu près de l'heure.
    fn act(path: String, body: &'static str, good: String) {
        let (panel, token) = with(|a| (a.s.panel.clone(), a.token.clone()));
        if token.is_empty() { return tray::alert(hwnd(), "Glow Bots", "Connecte-toi d’abord dans l’appli.", true); }
        std::thread::spawn(move || {
            let r = net::api("POST", &panel, &path, &token, &[("Content-Type", "application/json")], body.as_bytes());
            let e = match r { Ok(r) if r.status == 200 => Event::Say(good, true), Ok(r) => Event::Say(net::error_of(&r), true), Err(_) => Event::Say("Le manager ne répond pas. Réessaie dans un instant.".into(), true) };
            win::send(e);
            EPOCH.fetch_add(1, Ordering::SeqCst);
        });
    }

    fn menu() {
        let h = hwnd();
        let bots = with(|a| a.bots.clone());
        match tray::menu(h, bots.as_deref()) {
            None => {}
            Some(tray::Pick::Open) => show(),
            Some(tray::Pick::Look) => { with(|a| a.jump = None); tray::alert(h, "Glow Bots", "Je cherche une mise à jour…", false); updater::look(with(|a| a.s.panel.clone()), true); }
            Some(tray::Pick::Quit) => unsafe { let _ = DestroyWindow(h); },
            Some(tray::Pick::Page(id)) => open_bot(id),
            Some(tray::Pick::RestartAll) => {
                let ok = unsafe { MessageBoxW(Some(h), w!("Tous les bots vont s’arrêter puis repartir, en une minute environ. Redémarrer tous les bots ?"), w!("Glow Bots"), MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_SETFOREGROUND) } == IDYES;
                if ok { act("/api/bulk".into(), "{\"action\":\"restart\"}", "Tous les bots redémarrent.".into()); }
            }
            Some(tray::Pick::Act(id, what)) => {
                let name = bots.and_then(|b| b.into_iter().find(|b| b.id == id)).map(|b| b.name).unwrap_or_default();
                let good = match what { "restart" => format!("{name} redémarre."), "stop" => format!("{name} est arrêté."), _ => format!("{name} démarre.") };
                act(format!("/api/bots/{id}/{what}"), "{}", good);
            }
        }
    }

    /// Ce que l'interface demande.
    fn handle(outs: Vec<glow::ui::Out>) {
        use glow::ui::Out;
        let h = hwnd();
        for o in outs { match o {
            Out::Http { id, method, path, body, client } => {
                let (panel, token) = with(|a| (a.s.panel.clone(), a.token.clone()));
                let kind = if body.is_some() { "application/json" } else { "" };
                std::thread::spawn(move || win::send(Event::Reply(id, bridge::api(&panel, &token, method, &path, kind, client, body.as_deref().unwrap_or("").as_bytes()))));
            }
            Out::Image { url, max } => { std::thread::spawn(move || {
                let img = url.strip_prefix("https://").and_then(|r| r.split_once('/')).filter(|(host, _)| host.ends_with("discordapp.com") || host.ends_with("discordapp.net") || host.ends_with("discord.com"))
                    .and_then(|(host, path)| net::request("GET", &format!("https://{host}"), &format!("/{path}"), &[], &[], 20).ok()).filter(|r| r.status == 200)
                    .and_then(|r| glow::ui::images::decode(&r.body, max));
                win::send(Event::Image(format!("{url}@{max}"), img));
            }); }
            Out::Login => signin::start(with(|a| a.s.panel.clone())),
            Out::Logout => logged_out(),
            Out::Look => updater::look(with(|a| a.s.panel.clone()), true),
            Out::Install => install(),
            Out::Panel(t) => new_panel(&t),
            Out::Set(k, v) => { if with(|a| a.s.put(&k, &v)) { apply(&k); } keep(); }
            Out::Dark(d) => shell::title_bar(h, d),
            Out::Open(u) => if u.starts_with("https://") || u.starts_with("http://") { win::open_url(&u) },
            Out::Copy(t) => gui::clip_set(h, &t),
            Out::Pick { images, many } => { let f = gui::pick(h, images, many); ui(|u| u.files_in(f)); }
            Out::Save { name, bytes } => { let ok = gui::save(h, &name, &bytes); if ok { ui(|u| u.toast("Fichier enregistré.", glow::ui::kit::Tone::Ok)); } }
            Out::Moved(hash) => { with(|a| { if hash.starts_with("#/") { a.s.last = hash.clone(); } a.hash = hash; }); status(); }
        } }
    }

    fn logged_out() {
        signin::cancel();
        signin::keep("");
        with(|a| { a.token.clear(); a.bots = None; a.fallen = 0; });
        share();
        island::bots(None);
        status();
        ui(|u| u.logged_out());
    }

    fn new_panel(text: &str) {
        let Some(p) = clean_panel(text) else { return ui(|u| u.panel_error("Cette adresse n’est pas bonne. Exemple : 1.2.3.4:3000".into())) };
        std::thread::spawn(move || {
            let ok = net::request("GET", &p, "/api/state", &[], &[], 12).ok().filter(|r| r.status == 200)
                .and_then(|r| serde_json::from_slice::<Value>(&r.body).ok()).is_some_and(|v| v["brand"].is_string());
            win::send(if ok { Event::Panel(p) } else { Event::PanelError("Le manager Glow Bots ne répond pas à cette adresse.".into()) });
        });
    }

    fn apply(key: &str) {
        let (h, on) = with(|a| (a.hwnd, a.s.on(key)));
        match key {
            "windows" => shell::with_windows(on),
            "dessus" => unsafe { let _ = SetWindowPos(h, Some(if on { HWND_TOPMOST } else { HWND_NOTOPMOST }), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE); },
            "taille" => { gui::zoom(with(|a| a.s.num("taille"))); gui::soon(h, 1); }
            "ile" => island::enable(on),
            "ile_taille" | "ile_notifs" | "ile_texte" | "ile_couleur" | "ile_pochette" | "ile_bluetooth" => tune(),
            k if k.starts_with("statut") => status(),
            _ => {}
        }
    }

    fn tune() {
        let (t, n, w, c, p, b) = with(|a| { let g = |k: &str, d: &str| a.s.set[k].as_str().unwrap_or(d).to_string(); (g("ile_taille", "normale"), a.s.on("ile_notifs"), a.s.on("ile_texte"), g("ile_couleur", "nuit"), a.s.on("ile_pochette"), a.s.on("ile_bluetooth")) });
        island::tune(&t, n, w, &c, p, b);
    }

    /// La page a dit oui : on télécharge, puis l'installateur remplace l'appli et la rouvre.
    fn install() {
        let Some((panel, o)) = with(|a| if a.fetching { None } else { a.offer.clone().map(|o| { a.fetching = true; (a.s.panel.clone(), o) }) }) else {
            if with(|a| a.offer.is_none()) { ui(|u| u.no_update("Tu as déjà la dernière version.".into())); }
            return;
        };
        updater::fetch(panel, o, !visible());
    }

    fn event(e: Event) {
        match e {
            Event::Reply(id, r) => ui(|u| u.reply(id, r.status, &r.body)),
            Event::Image(k, i) => ui(|u| u.image_in(&k, i)),
            Event::Logged(t) => {
                signin::keep(&t);
                with(|a| a.token = t);
                share();
                ui(|u| u.logged());
                show();
                status();
            }
            Event::LoginError(t) => if !t.is_empty() { ui(|u| u.login_error(t)) },
            Event::LoggedOut => {}
            Event::Panel(p) => {
                // Autre manager : la session de l'ancien n'y part pas.
                let changed = with(|a| { let c = a.s.panel != p; a.s.panel = p.clone(); if c { a.token.clear(); a.bots = None; } c });
                if changed { signin::keep(""); island::bots(None); }
                keep();
                share();
                find_app_id();
                ui(|u| u.new_panel(p, !changed));
            }
            Event::PanelError(t) => ui(|u| u.panel_error(t)),
            Event::Pulse { bots, alerts, fallen } => {
                // L'icône du serveur peut manquer au premier essai (le manager la lit en arrière-plan) : on redemande.
                static LAST: AtomicU64 = AtomicU64::new(0);
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
                if with(|a| a.icon.is_empty() && !a.token.is_empty()) && now - LAST.load(Ordering::Relaxed) >= 60 { LAST.store(now, Ordering::Relaxed); find_app_id(); }
                let (up, all, h) = (bots.iter().filter(|b| b.up()).count(), bots.len(), hwnd());
                let show = with(|a| { if a.token.is_empty() { return None; } a.bots = Some(bots); a.fallen = fallen; Some(a.s.on("alertes")) });
                let Some(show) = show else { return };
                island::bots(Some((up, all, fallen)));
                tray::tip(h, &format!("Glow Bots : {up} sur {all} en ligne"));
                for x in alerts {
                    if show { with(|a| { a.jump = x.bot; a.alert = x.title.clone(); }); tray::alert(h, &x.title, &x.text, x.bad); }
                    island::say(&x.title, &x.text, if x.bad { island::Mood::Bad } else { island::Mood::Good });
                }
                report(None);
            }
            Event::Update(o) => {
                let (auto, first) = with(|a| { let f = a.offer.as_ref() != Some(&o); a.offer = Some(o.clone()); a.update = format!("version {} trouvée", o.version); (a.s.on("maj"), f) });
                // Fenêtre fermée : personne ne travaille dedans, on peut y aller.
                let now = auto && !visible() && with(|a| a.s.tried.trim_end_matches('!') != o.version);
                if first || now { let v = o.version.clone(); ui(|u| u.update(v, now)); }
                report(None);
            }
            Event::NoUpdate(t) => {
                with(|a| { a.fetching = false; a.update = t.clone(); });
                if visible() { ui(|u| u.no_update(t)); } else { tray::alert(hwnd(), "Glow Bots", &t, false); }
                report(None);
            }
            Event::Ready(path, o, hidden) => {
                with(|a| { a.s.tried = o.version.clone(); a.fetching = false; });
                keep();
                if updater::launch(&path, hidden) { unsafe { let _ = DestroyWindow(hwnd()); } }
                else { ui(|u| u.no_update("Windows a bloqué la mise à jour. Réessaie, ou lance l’installateur à la main.".into())); report(Some("installateur bloqué".into())); }
            }
            Event::Say(t, true) => { tray::alert(hwnd(), "Glow Bots", &t, false); island::say("Glow Bots", &t, island::Mood::Info); }
            Event::Say(id, false) => { with(|a| a.discord = id); status(); }
            Event::Icon(u) => { with(|a| a.icon = u.clone()); status(); fetch_logo(u); }
            Event::Logo(b) => if tray::set_logo(&b) { let _ = win::save("logo-serveur.img", &b); put_icons(hwnd()); },
        }
    }

    fn pulse(link: Shared) {
        std::thread::spawn(move || {
            let mut w = Watch::default();
            w.told = std::fs::read_to_string(win::data().join("alertes.txt")).unwrap_or_default().lines().map(String::from).collect();
            let mut who = (String::new(), String::new());
            loop {
                let turn = EPOCH.load(Ordering::SeqCst);
                let now = link.lock().unwrap().clone();
                if now != who { let told = std::mem::take(&mut w.told); w = Watch::default(); w.told = told; who = now.clone(); }
                if !now.1.is_empty() {
                    if let Some(bots) = net::api("GET", &now.0, "/api/app/pulse", &now.1, &[], &[]).ok().filter(|r| r.status == 200).and_then(|r| glow::app::alerts::read(&r.body)) {
                        let before = w.told.len();
                        let alerts = w.step(&bots, win::now_ms());
                        if w.told.len() != before { let _ = win::save("alertes.txt", w.told.iter().cloned().collect::<Vec<_>>().join("\n").as_bytes()); }
                        if *link.lock().unwrap() == now { win::send(Event::Pulse { fallen: w.fallen(), bots, alerts }); }
                    }
                }
                for _ in 0..60 { std::thread::sleep(Duration::from_millis(500)); if EPOCH.load(Ordering::SeqCst) != turn { std::thread::sleep(Duration::from_millis(700)); break; } }
            }
        });
    }

    unsafe extern "system" fn proc(h: HWND, m: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        if let Some(r) = gui::input(h, m, wp, lp) { return r; }
        match m {
            WM_PAINT => { gui::paint(h); LRESULT(0) }
            WM_ERASEBKGND => LRESULT(1),
            WM_EVENT => { while let Some(e) = win::next() { event(e); } LRESULT(0) }
            WM_SHOW => { show(); if wp.0 == 1 { ui(|u| u.go(glow::ui::Route::read("#/app"))); } LRESULT(0) }
            WM_QUITTER => { let _ = DestroyWindow(h); LRESULT(0) }
            WM_TRAY => {
                match lp.0 as u32 & 0xffff {
                    WM_LBUTTONUP => show(),
                    WM_RBUTTONUP => menu(),
                    NIN_BALLOONUSERCLICK => match with(|a| a.jump.take()) { Some(id) => open_bot(id), None => show() },
                    _ => {}
                }
                LRESULT(0)
            }
            WM_SIZE => { if wp.0 != SIZE_MINIMIZED as usize { handle(gui::frame(h)); } LRESULT(0) }
            WM_DPICHANGED => {
                let r = &*(lp.0 as *const RECT);
                let _ = SetWindowPos(h, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
                LRESULT(0)
            }
            WM_GETMINMAXINFO => {
                let d = GetDpiForWindow(h).max(96) as i32;
                (*(lp.0 as *mut MINMAXINFO)).ptMinTrackSize = POINT { x: 560 * d / 96, y: 420 * d / 96 };
                LRESULT(0)
            }
            WM_TIMER => {
                if wp.0 == gui::T_FRAME { handle(gui::frame(h)); }
                if wp.0 == T_LOOK { updater::look(with(|a| a.s.panel.clone()), false); }
                if wp.0 == T_IDLE {
                    // Fenêtre ouverte mais personne depuis 10 minutes : la page décide si elle peut fermer.
                    let go = with(|a| a.offer.as_ref().is_some_and(|o| a.s.on("maj") && a.s.tried.trim_end_matches('!') != o.version && !a.fetching));
                    if go && (!visible() || pc::idle_seconds() > 600) { ui(|u| u.install(false)); }
                }
                LRESULT(0)
            }
            WM_CLOSE => { if with(|a| a.s.on("ranger")) { hide(); } else { let _ = DestroyWindow(h); } LRESULT(0) }
            WM_QUERYENDSESSION => LRESULT(1),
            WM_ENDSESSION => { if wp.0 != 0 { keep(); } LRESULT(0) }
            WM_DESTROY => { tray::remove(h); island::enable(false); place(h); keep(); PostQuitMessage(0); LRESULT(0) }
            m if m != 0 && m == APP.with(|a| a.try_borrow().map(|a| a.taskbar).unwrap_or(0)) => { tray::add(h, tray::icon(h, false), "Glow Bots"); LRESULT(0) }
            _ => DefWindowProcW(h, m, wp, lp),
        }
    }

    fn place(h: HWND) {
        let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
        if unsafe { GetWindowPlacement(h, &mut p) }.is_ok() {
            let r = p.rcNormalPosition;
            let _ = win::save("fenetre.txt", format!("{} {} {} {} {}", r.left, r.top, r.right, r.bottom, (p.showCmd == SW_SHOWMAXIMIZED.0 as u32) as u8).as_bytes());
        }
    }
    fn placed(h: HWND) {
        let v: Vec<i32> = std::fs::read_to_string(win::data().join("fenetre.txt")).unwrap_or_default().split(' ').filter_map(|x| x.parse().ok()).collect();
        let [l, t, r, b, max] = v[..] else { return };
        let r = RECT { left: l, top: t, right: r, bottom: b };
        // Un écran débranché ne doit pas cacher la fenêtre.
        if r.right - r.left < 300 || r.bottom - r.top < 200 || unsafe { MonitorFromRect(&r, MONITOR_DEFAULTTONULL) }.is_invalid() { return; }
        unsafe {
            let _ = SetWindowPos(h, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
            if max == 1 { let _ = ShowWindow(h, SW_MAXIMIZE); }
        }
    }

    pub fn main() {
        // Un plantage laisse une trace et une fenêtre avec l'erreur, au lieu de disparaître sans rien dire.
        std::panic::set_hook(Box::new(|i| {
            let msg = format!("Glow Bots {VERSION}\n{i}");
            let _ = std::fs::write(win::data().join("plantage.txt"), &msg);
            let t: Vec<u16> = format!("L'appli a planté. Envoie une capture de ce message :\n\n{msg}").encode_utf16().chain([0]).collect();
            unsafe { windows::Win32::UI::WindowsAndMessaging::MessageBoxW(None, windows::core::PCWSTR(t.as_ptr()), w!("Glow Bots"), windows::Win32::UI::WindowsAndMessaging::MB_ICONERROR); }
        }));
        let args: Vec<String> = std::env::args().skip(1).collect();
        let discreet = args.iter().any(|a| a == "--discret" || a == "--ile");
        unsafe {
            let one = CreateMutexW(None, true, w!("GlowBots.UneSeule"));
            if GetLastError() == ERROR_ALREADY_EXISTS {
                if !discreet { if let Ok(h) = FindWindowW(CLASS, None) { let _ = AllowSetForegroundWindow(ASFW_ANY); let _ = PostMessageW(Some(h), WM_SHOW, WPARAM(0), LPARAM(0)); } }
                return;
            }
            let _one = one;
            let _ = SetCurrentProcessExplicitAppUserModelID(w!("GlowBots.App"));
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);

            let mut s = std::fs::read_to_string(win::data().join("reglages.json")).map(|t| Settings::parse(&t)).unwrap_or_default();
            let fresh = !s.version.is_empty() && glow::app::update::newer(VERSION, &s.version);
            let failed = glow::app::update::newer(&s.tried, VERSION);
            s.version = VERSION.into();
            // Échec signalé une seule fois, et pas de nouvel essai tout seul sur la même version (« ! »).
            if failed { s.tried.push('!'); }
            if s.tried == VERSION { s.tried.clear(); }
            updater::clean();
            let (on_top, start_win, isle) = (s.on("dessus"), s.on("windows"), s.on("ile"));
            with(|a| { a.s = s; a.token = signin::kept(); a.fresh = fresh; a.failed = failed; });
            keep();

            let me: HINSTANCE = GetModuleHandleW(None).unwrap().into();
            let c = WNDCLASSEXW { cbSize: size_of::<WNDCLASSEXW>() as u32, lpfnWndProc: Some(proc), hInstance: me, lpszClassName: CLASS, hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(), hbrBackground: CreateSolidBrush(COLORREF(0x001a0d0e)), ..Default::default() };
            RegisterClassExW(&c);
            let d = GetDpiForSystem().max(96) as i32;
            let Ok(h) = CreateWindowExW(if on_top { WS_EX_TOPMOST } else { WINDOW_EX_STYLE(0) }, CLASS, w!("Glow Bots"), WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, 1280 * d / 96, 820 * d / 96, None, None, Some(me), None) else { return report(Some("impossible de créer la fenêtre".into())) };
            with(|a| { a.hwnd = h; a.taskbar = RegisterWindowMessageW(w!("TaskbarCreated")); });
            win::set_ui(h);
            shell::title_bar(h, true);
            if let Ok(b) = std::fs::read(win::data().join("logo-serveur.img")) { tray::set_logo(&b); }
            put_icons(h);
            if !discreet { placed(h); }
            shell::forget_old();
            shell::with_windows(start_win);

            *LINK.lock().unwrap() = Some(Default::default());
            share();
            pulse(LINK.lock().unwrap().clone().unwrap());
            presence::run();
            find_app_id();
            tune();
            island::start(isle, || { win::send_show(); }, || { win::send_settings(); });

            let (set, known, fresh, failed, zoom) = with(|a| { let v = (a.s.clone(), !a.token.is_empty(), a.fresh, a.failed, a.s.num("taille")); (a.failed, a.fresh) = (false, false); v });
            let mut app = glow::ui::App::new(set, known, fresh, failed);
            app.boot();
            gui::open(app, zoom);
            with(|a| a.ready = true);
            gui::shown(visible());
            handle(gui::frame(h));
            SetTimer(Some(h), T_LOOK, 30 * 60 * 1000, None);
            SetTimer(Some(h), T_IDLE, 60 * 1000, None);
            updater::look(with(|a| a.s.panel.clone()), false);
            if !discreet { show(); }
            report(None);

            let mut m = MSG::default();
            while GetMessageW(&mut m, None, 0, 0).as_bool() { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
        }
    }
}
