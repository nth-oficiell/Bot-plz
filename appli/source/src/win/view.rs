//! La page, affichée par WebView2 (le moteur d'Edge, déjà dans Windows 10 et 11).
use super::*;
use std::{cell::RefCell, collections::HashMap, ffi::c_void};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::core::{Interface, Result, HRESULT, PWSTR, s};
use windows::Win32::{System::{Com::*, LibraryLoader::*}, UI::Shell::SHCreateMemStream};

const LOADER: &[u8] = include_bytes!("../../res/WebView2Loader.dll");
type Create = unsafe extern "system" fn(PCWSTR, PCWSTR, *mut c_void, *mut c_void) -> HRESULT;

#[derive(Clone)]
pub struct View { pub ctl: ICoreWebView2Controller, pub web: ICoreWebView2, env: ICoreWebView2Environment }

pub struct Hooks {
    /// méthode, chemin, type, vue client, corps -> numéro de la demande
    pub api: Box<dyn Fn(u64, String, String, String, bool, Vec<u8>)>,
    pub message: Box<dyn Fn(String)>,
    pub moved: Box<dyn Fn(String)>,
}

thread_local! {
    static WAIT: RefCell<HashMap<u64, (ICoreWebView2WebResourceRequestedEventArgs, ICoreWebView2Deferral)>> = RefCell::new(HashMap::new());
    static NEXT: std::cell::Cell<u64> = const { std::cell::Cell::new(1) };
}

unsafe fn take(p: PWSTR) -> String {
    if p.is_null() { return String::new(); }
    let t = p.to_string().unwrap_or_default();
    CoTaskMemFree(Some(p.0 as *const c_void));
    t
}
macro_rules! text { ($o:expr, $m:ident) => {{ let mut p = PWSTR::null(); if $o.$m(&mut p).is_ok() { take(p) } else { String::new() } }} }

pub fn open(h: HWND, hooks: Hooks, done: impl FnOnce(std::result::Result<View, String>) + 'static) {
    unsafe {
        let dll = data().join("WebView2Loader.dll");
        if std::fs::read(&dll).map(|b| b != LOADER).unwrap_or(true) { let _ = std::fs::write(&dll, LOADER); }
        let make: Option<Create> = LoadLibraryW(&HSTRING::from(dll.as_os_str())).ok()
            .and_then(|m| GetProcAddress(m, s!("CreateCoreWebView2EnvironmentWithOptions")))
            .map(|f| std::mem::transmute::<unsafe extern "system" fn() -> isize, Create>(f));
        let Some(make) = make else { return done(Err("chargeur incomplet".into())) };
        let done = std::rc::Rc::new(RefCell::new(Some(done)));
        let again = done.clone();
        let handler = CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |r, env| {
            let end = |x| if let Some(d) = done.borrow_mut().take() { d(x) };
            let Some(env) = env.filter(|_| r.is_ok()) else { end(Err(format!("moteur : {r:?}"))); return Ok(()) };
            let e2 = env.clone();
            let d2 = done.clone();
            let h2 = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(move |r, ctl| {
                let out = match ctl.filter(|_| r.is_ok()) {
                    None => Err(format!("fenêtre : {r:?}")),
                    Some(ctl) => setup(&e2, ctl, hooks).map_err(|e| format!("page : {e}")),
                };
                if let Some(d) = d2.borrow_mut().take() { d(out); }
                Ok(())
            }));
            if let Err(e) = env.CreateCoreWebView2Controller(h, &h2) { end(Err(format!("fenêtre : {e}"))); }
            Ok(())
        }));
        let folder = HSTRING::from(data().join("Navigateur").as_os_str());
        let hr = make(PCWSTR::null(), PCWSTR(folder.as_ptr()), std::ptr::null_mut(), handler.as_raw());
        if hr.is_err() { let d = again.borrow_mut().take(); if let Some(d) = d { d(Err(format!("moteur absent : {hr:?}"))); } }
    }
}

unsafe fn setup(env: &ICoreWebView2Environment, ctl: ICoreWebView2Controller, hooks: Hooks) -> Result<View> {
    let web = ctl.CoreWebView2()?;
    let s = web.Settings()?;
    s.SetIsStatusBarEnabled(false)?;
    s.SetAreDevToolsEnabled(cfg!(debug_assertions))?;
    s.SetIsZoomControlEnabled(false)?;
    s.SetAreHostObjectsAllowed(false)?;
    if let Ok(c) = ctl.cast::<ICoreWebView2Controller2>() { let _ = c.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR { A: 255, R: 14, G: 13, B: 26 }); }
    let mut t = 0i64;
    let Hooks { api, message, moved } = hooks;

    web.AddWebResourceRequestedFilter(&HSTRING::from(format!("{}/*", bridge::ORIGIN)), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
    let e2 = env.clone();
    web.add_WebResourceRequested(&WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let req = args.Request()?;
        let url = text!(req, Uri);
        let method = text!(req, Method);
        let Some(path) = bridge::path(&url).map(String::from) else { return Ok(()) };
        if !path.starts_with("/api/") {
            let clean = path.split('?').next().unwrap_or("/");
            let r = match bridge::file(clean) { Some((k, b)) => reply(&e2, 200, k, b)?, None => reply(&e2, 404, "text/plain", b"")? };
            return args.SetResponse(&r);
        }
        let heads = req.Headers()?;
        let head = |n: &str| { let mut p = PWSTR::null(); if heads.GetHeader(&HSTRING::from(n), &mut p).is_ok() { take(p) } else { String::new() } };
        let (kind, client) = (head("Content-Type"), head("X-Glow-View") == "client");
        let body = req.Content().ok().map(|s| read(&s)).unwrap_or_default();
        let id = NEXT.with(|n| { n.set(n.get() + 1); n.get() });
        WAIT.with(|w| -> Result<()> { w.borrow_mut().insert(id, (args.clone(), args.GetDeferral()?)); Ok(()) })?;
        api(id, method, path, kind, client, body);
        Ok(())
    })), &mut t)?;

    web.add_WebMessageReceived(&WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
        if let Some(a) = args {
            // Seule notre page peut donner des ordres.
            if bridge::path(&text!(a, Source)).is_some() { message(text!(a, WebMessageAsJson)); }
        }
        Ok(())
    })), &mut t)?;
    web.add_SourceChanged(&SourceChangedEventHandler::create(Box::new(move |w, _| {
        if let Some(w) = w { let u = text!(w, Source); if let Some((_, h)) = u.split_once('#') { moved(format!("#{h}")); } else { moved(String::new()); } }
        Ok(())
    })), &mut t)?;
    web.add_NavigationStarting(&NavigationStartingEventHandler::create(Box::new(|_, args| {
        if let Some(a) = args { let u = text!(a, Uri); if bridge::path(&u).is_none() { a.SetCancel(true)?; open_url(&u); } }
        Ok(())
    })), &mut t)?;
    web.add_NewWindowRequested(&NewWindowRequestedEventHandler::create(Box::new(|_, args| {
        if let Some(a) = args { a.SetHandled(true)?; open_url(&text!(a, Uri)); }
        Ok(())
    })), &mut t)?;
    Ok(View { ctl, web, env: env.clone() })
}

unsafe fn read(s: &IStream) -> Vec<u8> {
    let mut out = vec![];
    let mut b = vec![0u8; 64 * 1024];
    loop {
        let mut n = 0u32;
        let r = s.Read(b.as_mut_ptr() as *mut c_void, b.len() as u32, Some(&mut n));
        if r.is_err() || n == 0 || out.len() > net::MAX { return out; }
        out.extend_from_slice(&b[..n as usize]);
    }
}

unsafe fn reply(env: &ICoreWebView2Environment, status: u16, kind: &str, body: &[u8]) -> Result<ICoreWebView2WebResourceResponse> {
    let kind: String = kind.chars().filter(|c| !c.is_control()).collect();
    let head = format!("Content-Type: {kind}\r\nCache-Control: no-store\r\nContent-Security-Policy: {}\r\nX-Content-Type-Options: nosniff", bridge::CSP);
    let s = SHCreateMemStream(Some(body));
    env.CreateWebResourceResponse(s.as_ref(), status as i32, &HSTRING::from(if status < 400 { "OK" } else { "Erreur" }), &HSTRING::from(head))
}

impl View {
    pub fn answer(&self, id: u64, r: &net::Reply) {
        let Some((args, wait)) = WAIT.with(|w| w.borrow_mut().remove(&id)) else { return };
        unsafe {
            if let Ok(x) = reply(&self.env, r.status, if r.kind.is_empty() { "application/json" } else { &r.kind }, &r.body) { let _ = args.SetResponse(&x); }
            let _ = wait.Complete();
        }
    }
    pub fn tell(&self, v: &serde_json::Value) { unsafe { let _ = self.web.PostWebMessageAsJson(&HSTRING::from(v.to_string())); } }
    pub fn go(&self, hash: &str) {
        // Le texte passe par JSON : jamais recopié tel quel dans du code.
        let js = format!("location.hash = {}", serde_json::Value::from(hash));
        unsafe { let _ = self.web.ExecuteScript(&HSTRING::from(js), None); }
    }
    pub fn fit(&self, r: RECT) { unsafe { let _ = self.ctl.SetBounds(r); } }
    pub fn zoom(&self, pct: i64) { unsafe { let _ = self.ctl.SetZoomFactor(pct as f64 / 100.0); } }
    pub fn shown(&self, on: bool) { unsafe { let _ = self.ctl.SetIsVisible(on); } }
    pub fn focus(&self) { unsafe { let _ = self.ctl.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC); } }
    pub fn start(&self) { unsafe { let _ = self.web.Navigate(&HSTRING::from(format!("{}/", bridge::ORIGIN))); } }
}
