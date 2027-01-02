//! L'interface, dessinée par l'appli elle-même. Elle ne connaît que l'API du manager.
//! Elle ne touche pas à Windows : elle dépose des demandes dans `out`, et reçoit les réponses par `App::reply` et ses voisines.
pub mod fmt;
pub mod images;
pub mod soft;
pub mod kit;
pub mod lang;
mod frame;
mod pages;
mod schema;

use crate::app::settings::Settings;
use egui::{ColorImage, TextureHandle, TextureId};
use fmt::*;
use serde_json::{json, Map, Value};
use std::{collections::{BTreeSet, HashMap, HashSet}, rc::Rc};

/// Ce que l'interface demande au programme.
#[derive(Debug)]
pub enum Out {
    Http { id: u64, method: &'static str, path: String, body: Option<String>, client: bool },
    Image { url: String, max: u32 },
    Login, Logout, Look, Install,
    Panel(String),
    Set(String, Value),
    Dark(bool),
    Open(String),
    Copy(String),
    Pick { images: bool, many: bool },
    Save { name: String, bytes: Vec<u8> },
    Moved(String),
}

type Back = Box<dyn FnOnce(&mut App, Result<Value, String>)>;
type Then = Box<dyn FnOnce(&mut App)>;
type Files = Vec<(String, Vec<u8>)>;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Route { pub view: String, pub id: i64, pub tab: String, pub gid: String, pub section: String, pub path: String }
impl Route {
    pub fn page(view: &str) -> Route { Route { view: view.into(), ..Default::default() } }
    pub fn bot(id: i64, tab: &str) -> Route { Route { view: "bot".into(), id, tab: tab.into(), ..Default::default() } }
    pub fn files(path: &str) -> Route { Route { view: "files".into(), path: path.into(), ..Default::default() } }
    pub fn read(hash: &str) -> Route {
        let p: Vec<String> = hash.trim_start_matches('#').trim_start_matches('/').split('/').filter(|x| !x.is_empty()).map(dec_url).collect();
        let at = |i: usize| p.get(i).map(String::as_str).unwrap_or("");
        match at(0) {
            "bot" => match at(1).parse() {
                Ok(id) => Route { view: "bot".into(), id, tab: if at(2).is_empty() { "apercu".into() } else { at(2).into() }, gid: if at(3).bytes().all(|c| c.is_ascii_digit()) { at(3).into() } else { String::new() }, section: at(4).into(), path: String::new() },
                Err(_) => Route::page("bots"),
            },
            "manager" => Route { view: "manager".into(), section: at(1).into(), ..Default::default() },
            "files" => Route::files(&p[1..].join("/")),
            "" => Route::page("overview"),
            v => Route::page(v),
        }
    }
    pub fn hash(&self) -> String {
        match self.view.as_str() {
            "bot" => format!("#/bot/{}/{}{}{}", self.id, self.tab, if self.gid.is_empty() { if self.section.is_empty() { "" } else { "/-" }.to_string() } else { format!("/{}", self.gid) }, if self.section.is_empty() { String::new() } else { format!("/{}", self.section) }),
            "manager" => format!("#/manager{}", if self.section.is_empty() { String::new() } else { format!("/{}", self.section) }),
            "files" => format!("#/files{}", self.path.split('/').filter(|x| !x.is_empty()).map(|x| format!("/{}", enc(x))).collect::<String>()),
            v => format!("#/{v}"),
        }
    }
    /// La même page, à la section près : les réglages modifiés restent valables.
    pub fn scope(&self) -> (String, i64, String, String, String) { (self.view.clone(), self.id, self.tab.clone(), self.gid.clone(), self.path.clone()) }
}
fn dec_url(t: &str) -> String {
    let b = t.as_bytes();
    let (mut o, mut i) = (vec![], 0);
    while i < b.len() {
        if b[i] == b'%' { if let Some(x) = t.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) { o.push(x); i += 3; continue; } }
        o.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&o).into_owned()
}

pub struct Confirm { title: String, text: String, label: String, danger: bool, run: Then }
struct Toast { text: String, tone: kit::Tone, at: f64, undo: Option<String> }
enum Img { Wait, Ready(TextureHandle, [usize; 2]), Bad }
#[derive(Clone, Default, PartialEq)]
enum Ask { #[default] None, Token, New, Rename(String), Copy(String), Move }

#[derive(Default)]
struct OpenFile { path: String, sha: Value, kind: String, text: String, draft: String, locked: bool, crlf: bool, image: String }
impl OpenFile { fn dirty(&self) -> bool { self.draft != self.text } }

/// Tout ce que l'interface sait.
pub struct App {
    pub out: Vec<Out>,
    waiting: HashMap<u64, (Back, f64)>,
    next: u64,
    loading: HashSet<&'static str>,
    busy: HashSet<String>,
    time: f64,
    images: HashMap<String, Img>,
    ctx: Option<egui::Context>,
    back: Option<TextureHandle>,
    back_for: Option<bool>,

    // l'appli
    pub set: Settings,
    pub known: bool,
    gate: bool,
    gate_error: String,
    auto: bool,
    booting: bool,
    lost: Option<String>,
    lost_at: f64,
    address: String,
    address_say: String,
    ready: String,
    look_say: String,
    updating: bool,
    news: bool,
    after_boot: Option<&'static str>,
    ping: Option<Option<u32>>,

    // le manager
    state: Rc<Value>,
    me: Option<Rc<Value>>,
    as_client: bool,
    overview: Rc<Value>, bots: Rc<Vec<Value>>, servers: Rc<Value>, errors: Rc<Value>, audit: Rc<Value>, blacklist: Rc<Value>, tickets: Rc<Value>, ticket: Rc<Value>, mk: Rc<Value>, mkx: Rc<Value>, team: Rc<Value>, monitor: Rc<Value>, live: Rc<Value>, sales: Rc<Value>, alerts: Rc<Value>, backups: Rc<Value>,
    due_all: f64, due_fast: f64, due_ping: f64, due_sales: f64, due_back: f64, back_left: u32,

    // la page ouverte
    pub route: Route,
    shown: Route,
    entered: f64,
    top: bool,
    leave: Option<Route>,
    find: String,
    find_bot: String,
    filter: String,
    error_bot: String,
    by_month: bool,
    detail: Rc<Value>, cfg: Rc<Value>, cfg_error: String, draft: Map<String, Value>, typing: HashMap<String, String>, stats: Rc<Value>, stats_days: i64, perf: Rc<Value>, debug: Rc<Value>,
    dbg_file: Option<(String, String, String)>,
    form: HashMap<&'static str, String>,
    form_for: i64,
    code_open: bool,
    picking: String,
    repo: Rc<Value>, repo_error: String, file: Option<OpenFile>, file_note: String, picked: BTreeSet<String>, last_pick: Option<usize>, changes: Rc<Value>,
    backup_open: Option<(String, Rc<Value>, String)>,
    backup_form: Option<(bool, bool, i64)>,

    // par-dessus
    confirm: Option<Confirm>,
    ask: Ask, ask_text: String, ask_new: bool,
    toasts: Vec<Toast>,
    palette: Option<(String, usize, bool)>,
}

fn nil() -> Rc<Value> { Rc::new(Value::Null) }
pub fn awake(b: &Value) -> bool { matches!(b["state"].as_str(), Some("online" | "starting")) }
pub fn blocked(b: &Value) -> bool { matches!(b["state"].as_str(), Some("suspended" | "expired" | "no_token" | "retired")) }
pub fn state_of(b: &Value) -> (&'static str, kit::Tone) {
    use kit::Tone::*;
    match b["state"].as_str().unwrap_or("") {
        "online" => ("En ligne", Ok), "starting" => ("Démarrage…", Warn), "offline" | "stopped" => ("Arrêté", Muted), "no_token" => ("Token manquant", Muted),
        "suspended" => ("Suspendu", Bad), "expired" => ("Expiré", Bad), "retired" => ("Plus proposé", Muted), _ => ("Inconnu", Muted),
    }
}
pub fn name_of(b: &Value) -> String { first(&[&b["name"], &b["product"]]) }
/// Ces bots-là n'ont ni réglages ni débogage dans l'appli.
pub fn off_limits(p: &str) -> bool { matches!(p, "Raid" | "Dmall" | "Everyone" | "Boost") }

impl App {
    pub fn new(set: Settings, known: bool, fresh: bool, failed: bool) -> App {
        let route = Route::read(&set.start());
        App {
            address: set.panel.trim_start_matches("http://").into(),
            set, known, route: route.clone(), shown: Route::default(), gate: false, gate_error: String::new(), auto: true, booting: false, lost: None, lost_at: 0.0, address_say: String::new(), ready: String::new(), look_say: String::new(), updating: false, news: false,
            after_boot: if failed { Some("failed") } else if fresh { Some("fresh") } else { None }, ping: None,
            out: vec![], waiting: HashMap::new(), next: 1, loading: HashSet::new(), busy: HashSet::new(), time: 0.0, images: HashMap::new(), ctx: None, back: None, back_for: None,
            state: nil(), me: None, as_client: false, overview: nil(), bots: Rc::new(vec![]), servers: nil(), errors: nil(), audit: nil(), blacklist: nil(), tickets: nil(), ticket: nil(), mk: nil(), mkx: nil(), team: nil(), monitor: nil(), live: nil(), sales: nil(), alerts: nil(), backups: nil(),
            due_all: 0.0, due_fast: 0.0, due_ping: 0.0, due_sales: 0.0, due_back: 0.0, back_left: 0,
            entered: 0.0, top: false, leave: None, find: String::new(), find_bot: String::new(), filter: "all".into(), error_bot: String::new(), by_month: false,
            detail: nil(), cfg: nil(), cfg_error: String::new(), draft: Map::new(), typing: HashMap::new(), stats: nil(), stats_days: 7, perf: nil(), debug: nil(), dbg_file: None, form: HashMap::new(), form_for: 0, code_open: false, picking: String::new(),
            repo: nil(), repo_error: String::new(), file: None, file_note: String::new(), picked: BTreeSet::new(), last_pick: None, changes: nil(), backup_open: None, backup_form: None,
            confirm: None, ask: Ask::None, ask_text: String::new(), ask_new: false, toasts: vec![], palette: None,
        }
    }

    // -------------------------------------------------------------- demandes

    fn api(&mut self, method: &'static str, path: impl Into<String>, body: Option<Value>, back: impl FnOnce(&mut App, Result<Value, String>) + 'static) {
        let id = self.next;
        self.next += 1;
        self.waiting.insert(id, (Box::new(back), self.time));
        self.out.push(Out::Http { id, method, path: path.into(), body: body.map(|b| b.to_string()), client: self.as_client });
    }
    /// La réponse du manager. 502 : il ne répond pas.
    pub fn reply(&mut self, id: u64, status: u16, body: &[u8]) {
        let Some((back, at)) = self.waiting.remove(&id) else { return };
        self.ping = Some(if status == 502 { None } else { Some((((self.clock() - at) * 1000.0).round() as u32).max(1)) });
        let v = serde_json::from_slice::<Value>(body).unwrap_or(Value::Null);
        if status == 401 && self.me.is_some() {
            self.forget();
            self.known = false;
            return back(self, Err("Connexion requise.".into()));
        }
        let r = if (200..300).contains(&status) { Ok(v) } else { Err(v["error"].as_str().map(String::from).unwrap_or_else(|| format!("Erreur {status}"))) };
        back(self, r);
    }
    fn clock(&self) -> f64 { self.ctx.as_ref().map(|c| c.input(|i| i.time)).unwrap_or(self.time).max(self.time) }
    /// Une lecture : jamais deux fois la même en même temps, et une erreur ne dérange pas.
    fn load(&mut self, key: &'static str, path: impl Into<String>, then: impl FnOnce(&mut App, Value) + 'static) {
        if !self.loading.insert(key) { return; }
        self.api("GET", path, None, move |a, r| { a.loading.remove(key); if let Ok(v) = r { then(a, v); } });
    }
    /// Une action : le bouton attend, puis le manager dit ce qu'il a fait.
    fn post(&mut self, key: impl Into<String>, path: impl Into<String>, body: Value, then: impl FnOnce(&mut App, Value) + 'static) {
        let key = key.into();
        if !self.busy.insert(key.clone()) { return; }
        self.api("POST", path, Some(body), move |a, r| {
            a.busy.remove(&key);
            match r {
                Ok(v) => { let t = s(&v["message"]); if !t.is_empty() { a.toast(t, if i(&v["failed"]) > 0 { kit::Tone::Bad } else { kit::Tone::Ok }); } then(a, v) }
                Err(e) => a.toast(e, kit::Tone::Bad),
            }
        });
    }
    fn is_busy(&self, key: &str) -> bool { self.busy.contains(key) }
    pub fn toast(&mut self, t: impl Into<String>, tone: kit::Tone) {
        let text = t.into();
        self.toasts.retain(|x| x.text != text);
        self.toasts.push(Toast { text, tone, at: self.time, undo: None });
        if self.toasts.len() > 4 { self.toasts.remove(0); }
    }
    fn confirm(&mut self, title: impl Into<String>, text: impl Into<String>, label: &str, danger: bool, run: impl FnOnce(&mut App) + 'static) {
        self.confirm = Some(Confirm { title: title.into(), text: text.into(), label: label.into(), danger, run: Box::new(run) });
    }

    // -------------------------------------------------------------- démarrage et relevés

    fn owner(&self) -> bool { self.me.as_ref().is_some_and(|m| b(&m["isOwner"])) }
    /// Un droit donné par un owner à un membre de l'équipe.
    fn can(&self, right: &str) -> bool { self.me.as_ref().is_some_and(|m| list(&m["team"]).iter().any(|x| s(x) == right)) }
    fn forget(&mut self) {
        self.me = None;
        self.overview = nil(); self.bots = Rc::new(vec![]); self.servers = nil(); self.errors = nil(); self.audit = nil(); self.blacklist = nil(); self.tickets = nil(); self.ticket = nil(); self.team = nil(); self.monitor = nil(); self.live = nil(); self.sales = nil(); self.alerts = nil(); self.backups = nil(); self.repo = nil();
        self.clear_page();
        self.confirm = None; self.ask = Ask::None; self.palette = None; self.leave = None;
        self.shown = Route::default();
    }
    fn clear_page(&mut self) {
        self.cfg = nil(); self.cfg_error.clear(); self.draft.clear(); self.typing.clear(); self.stats = nil(); self.perf = nil(); self.debug = nil(); self.dbg_file = None; self.code_open = false;
        self.file = None; self.file_note.clear(); self.picked.clear(); self.last_pick = None; self.changes = nil(); self.backup_open = None;
    }
    pub fn boot(&mut self) {
        if self.booting { return; }
        self.booting = true;
        self.api("GET", "/api/state", None, |a, r| {
            a.booting = false;
            match r {
                Ok(v) if v["brand"].is_string() => {
                    a.lost = None;
                    a.me = v["user"].is_object().then(|| Rc::new(v["user"].clone()));
                    a.state = Rc::new(v);
                    a.back_left = 0;
                    if a.me.is_none() { a.forget(); return a.first_login(); }
                    a.gate = false;
                    a.shown = Route::default();
                    a.load_all();
                    a.due_ping = a.time + 1.5;
                    match a.after_boot.take() {
                        Some("failed") => a.toast("La mise à jour n’a pas pu s’installer. Réessaie depuis Réglages de l’appli, ou lance l’installateur à la main.", kit::Tone::Bad),
                        Some(_) => a.news = true,
                        None => {}
                    }
                }
                Ok(_) => { a.lost = Some("Cette adresse répond, mais ce n’est pas le manager Glow Bots.".into()); a.lost_at = a.time; }
                Err(e) => { a.lost = Some(e.replace("Le manager ne répond pas. ", "")); a.lost_at = a.time; }
            }
        });
    }
    /// Au premier lancement, la page Discord s'ouvre toute seule.
    fn first_login(&mut self) {
        let ready = i(&self.state["app"]) > 0 && b(&self.state["configured"]);
        if ready && self.auto && !self.known && !self.gate { self.gate = true; self.out.push(Out::Login); }
        if ready { self.auto = false; }
    }

    fn load_all(&mut self) {
        self.due_all = self.time + 20.0;
        self.load("overview", "/api/overview", |a, v| a.overview = Rc::new(v));
        self.load("bots", "/api/bots", |a, v| a.bots = Rc::new(list(&v["bots"]).to_vec()));
        self.load("servers", "/api/servers", |a, v| a.servers = Rc::new(v));
        let q = if self.error_bot.is_empty() { String::new() } else { format!("?bot={}", enc(&self.error_bot)) };
        self.load("errors", format!("/api/errors{q}"), |a, v| a.errors = Rc::new(v));
        self.load("audit", "/api/audit", |a, v| a.audit = Rc::new(v));
        if self.owner() || self.can("blacklist") { self.load("blacklist", "/api/blacklist", |a, v| a.blacklist = Rc::new(v)); }
        if self.owner() || self.can("tickets") { self.load_tickets(); }
        if self.owner() && !self.as_client { self.load("team", "/api/team", |a, v| a.team = Rc::new(v)); }
    }
    /// Toutes les 5 secondes, seulement ce que la page montre.
    fn load_fast(&mut self) {
        self.due_fast = self.time + 5.0;
        let r = self.route.clone();
        match (r.view.as_str(), r.tab.as_str()) {
            ("overview", _) => {
                self.load("monitor", "/api/monitor", |a, v| a.monitor = Rc::new(v));
                if self.owner() { self.load("live", "/api/live", |a, v| a.live = Rc::new(v)); }
            }
            ("monitor", _) => self.load("monitor", "/api/monitor", |a, v| a.monitor = Rc::new(v)),
            ("live", _) => self.load("live", "/api/live", |a, v| a.live = Rc::new(v)),
            ("sales", _) if self.time >= self.due_sales => { self.due_sales = self.time + 30.0; self.load("sales", "/api/sales", |a, v| a.sales = Rc::new(v)); }
            ("bot", "perf") => self.load("perf", format!("/api/bots/{}/perf", r.id), move |a, v| if a.route.scope() == r.scope() { a.perf = Rc::new(v) }),
            ("bot", "debug") => self.load_debug(),
            _ => {}
        }
    }
    fn load_debug(&mut self) {
        let r = self.route.clone();
        if !self.loading.insert("debug") { return; }
        self.api("GET", format!("/api/bots/{}/debug", r.id), None, move |a, v| {
            a.loading.remove("debug");
            if a.route.scope() != r.scope() { return; }
            match v { Ok(v) => { a.debug = Rc::new(v); a.cfg_error.clear(); } Err(e) => if a.debug.is_null() { a.cfg_error = e } }
        });
    }
    fn load_bot(&mut self) {
        let id = self.route.id;
        self.api("GET", format!("/api/bots/{id}"), None, move |a, r| {
            if a.route.view != "bot" || a.route.id != id { return; }
            match r {
                Ok(v) => {
                    let first = i(&a.detail["id"]) != id;
                    a.detail = Rc::new(v);
                    if first { a.form_for = 0; a.open_tab(); }
                }
                Err(e) => { a.toast(e, kit::Tone::Bad); if a.detail.is_null() { a.go(Route::page("bots")); } }
            }
        });
    }
    /// Le bot est connu : on vérifie l'onglet et le serveur, puis on lit ce qu'il faut.
    fn open_tab(&mut self) {
        let d = self.detail.clone();
        if !self.tabs(&d).iter().any(|(t, _)| *t == self.route.tab) { self.route.tab = "apercu".into(); }
        if matches!(self.route.tab.as_str(), "reglages" | "stats") {
            let all = list(&d["servers"]);
            if !all.iter().any(|x| s(&x["id"]) == self.route.gid) { self.route.gid = all.first().map(|x| s(&x["id"])).unwrap_or_default(); self.route.section.clear(); }
        } else if self.route.tab != "config" { self.route.gid.clear(); }
        self.shown = self.route.clone();
        match self.route.tab.as_str() {
            "config" | "reglages" => self.load_cfg(),
            "stats" => self.load_stats(),
            "perf" | "debug" => self.load_fast(),
            _ => {}
        }
    }
    fn cfg_path(r: &Route) -> Option<String> {
        Some(match (r.view.as_str(), r.tab.as_str()) {
            ("manager", _) => "/api/manager".into(),
            ("bot", "config") => format!("/api/bots/{}/settings", r.id),
            ("bot", "reglages") if !r.gid.is_empty() => format!("/api/bots/{}/guilds/{}/settings", r.id, r.gid),
            _ => return None,
        })
    }
    fn load_cfg(&mut self) {
        let r = self.route.clone();
        let Some(p) = Self::cfg_path(&r) else { return };
        self.api("GET", p, None, move |a, v| {
            if a.route.scope() != r.scope() { return; }
            match v { Ok(v) => { a.cfg = Rc::new(v); a.cfg_error.clear(); } Err(e) => a.cfg_error = e }
        });
    }
    fn load_stats(&mut self) {
        let r = self.route.clone();
        if r.gid.is_empty() { return; }
        self.api("GET", format!("/api/bots/{}/guilds/{}/stats?days={}", r.id, r.gid, self.stats_days), None, move |a, v| {
            if a.route.scope() != r.scope() { return; }
            match v { Ok(v) => a.stats = Rc::new(v), Err(e) => a.toast(e, kit::Tone::Bad) }
        });
    }
    fn say_alive(&mut self) {
        self.due_ping = self.time + 15.0;
        let r = &self.route;
        let on_bot = r.view == "bot";
        let body = json!({ "id": self.page_id(), "view": r.view, "bot": on_bot.then_some(r.id), "tab": on_bot.then(|| r.tab.clone()), "bye": false });
        self.api("POST", "/api/ping", Some(body), |_, _| {});
    }
    /// Un numéro au hasard pour cette ouverture de l'appli, gardé tant qu'elle tourne.
    fn page_id(&self) -> String {
        static ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
        ID.get_or_init(|| { use std::hash::{BuildHasher, Hasher}; format!("{:016x}", std::collections::hash_map::RandomState::new().build_hasher().finish()) }).clone()
    }

    fn tick(&mut self) {
        if self.lost.is_some() && self.time > self.lost_at + 8.0 { self.lost_at = self.time; self.boot(); }
        if self.back_left > 0 && self.time >= self.due_back {
            self.due_back = self.time + 2.0;
            self.back_left -= 1;
            if self.back_left == 0 { return self.toast("Le manager ne répond toujours pas. Regarde sur l’hébergeur.", kit::Tone::Bad); }
            self.api("GET", "/api/state", None, |a, r| if a.back_left > 0 && r.is_ok_and(|v| b(&v["configured"])) { a.back_left = 0; a.toast("Le manager est revenu.", kit::Tone::Ok); a.forget(); a.boot(); });
        }
        if self.me.is_none() { return; }
        if self.time >= self.due_all { self.load_all(); }
        if self.time >= self.due_fast { self.load_fast(); }
        if self.time >= self.due_ping { self.say_alive(); }
    }
    /// Après un redémarrage du manager : on attend qu'il réponde.
    fn come_back(&mut self) { self.back_left = 60; self.due_back = self.time + 5.0; }

    // -------------------------------------------------------------- pages

    pub fn dirty(&self) -> bool { !self.draft.is_empty() || self.file.as_ref().is_some_and(OpenFile::dirty) || self.dbg_file.as_ref().is_some_and(|f| f.1 != f.2) }
    pub fn go(&mut self, to: Route) {
        if to.scope() != self.route.scope() && self.dirty() {
            self.leave = Some(to);
            return self.confirm("Quitter sans enregistrer ?", "Tes derniers changements ne sont pas enregistrés.", "Quitter sans enregistrer", true, |a| {
                a.draft.clear(); a.typing.clear(); a.file = None; a.dbg_file = None;
                if let Some(r) = a.leave.take() { a.go(r); }
            });
        }
        self.route = to;
        self.top = true;
    }
    /// La page a changé : on oublie l'ancienne et on lit la nouvelle.
    fn arrive(&mut self) {
        let (old, new) = (self.shown.clone(), self.route.clone());
        if old == new { return; }
        self.shown = new.clone();
        self.out.push(Out::Moved(new.hash()));
        self.top = true;
        if old.scope() == new.scope() { return; }
        self.entered = self.time;
        self.clear_page();
        if old.view != new.view { self.find.clear(); }
        let pages = self.all_pages();
        if new.view != "bot" && !pages.iter().any(|p| p.0 == new.view) { self.route = Route::page("overview"); return; }
        self.due_ping = self.due_ping.min(self.time + 1.1);
        self.due_fast = self.time;
        match new.view.as_str() {
            "bot" => if i(&self.detail["id"]) == new.id && !self.detail.is_null() { self.open_tab() } else { self.detail = nil(); self.load_bot() },
            "manager" => { self.load_cfg(); self.load_backups(); }
            "files" => self.load_files(false),
            "account" => self.load("alerts", "/api/alerts", |a, v| a.alerts = Rc::new(v)),
            _ => {}
        }
        if new.view != "bot" { self.detail = nil(); }
    }

    fn act(&mut self, what: &str, id: i64) {
        let key = format!("bot{id}");
        self.post(key, format!("/api/bots/{id}/{what}"), json!({}), move |a, _| a.after_act(id));
    }
    fn after_act(&mut self, id: i64) { self.load_all(); if self.route.view == "bot" && self.route.id == id { self.load_bot(); } }
    fn bulk(&mut self, what: &'static str) {
        let (t, x, l, d) = match what {
            "start" => ("Tout démarrer", "Tous les bots qui le peuvent (token valide, pas suspendus, pas expirés) vont démarrer.", "Tout démarrer", false),
            "restart" => ("Tout redémarrer", "Tous les bots qui le peuvent vont redémarrer.", "Tout redémarrer", false),
            _ => ("Tout arrêter", "Tous les bots seront arrêtés et resteront éteints.", "Tout arrêter", true),
        };
        let who = if self.owner() { "Cela concerne tous les bots du manager." } else { "Cela concerne tes bots." };
        self.confirm(t, format!("{x} {who}"), l, d, move |a| { a.toast("C’est parti…", kit::Tone::Muted); a.post("bulk", "/api/bulk", json!({ "action": what }), |a, _| a.load_all()); });
    }
    fn refresh(&mut self) {
        if self.route.view == "files" { if self.file.as_ref().is_some_and(OpenFile::dirty) { return self.toast("Enregistre d’abord tes changements.", kit::Tone::Bad); } self.load_files(true); }
        self.load_all();
        self.due_fast = self.time;
        self.due_sales = 0.0;
        if self.route.view == "bot" { self.load_bot(); if self.draft.is_empty() { self.load_cfg(); } }
        self.toast("Données actualisées.", kit::Tone::Muted);
    }

    // -------------------------------------------------------------- nouvelles du programme

    pub fn logged(&mut self) { self.gate = false; self.gate_error.clear(); self.known = true; self.boot(); }
    pub fn logged_out(&mut self) { self.as_client = false; self.known = false; self.gate = false; self.auto = false; self.forget(); self.boot(); }
    pub fn login_error(&mut self, t: String) { self.gate = false; self.gate_error = t; }
    pub fn new_panel(&mut self, p: String, same: bool) { self.address = p.trim_start_matches("http://").into(); self.set.panel = p; self.address_say = "C’est changé.".into(); if !same { self.known = false; self.forget(); } self.boot(); }
    pub fn panel_error(&mut self, t: String) { self.address_say = t; }
    pub fn update(&mut self, version: String, now: bool) { self.ready = version; self.look_say.clear(); if now { self.install(false); } }
    pub fn no_update(&mut self, t: String) { if self.updating { self.updating = false; self.toast(t.clone(), kit::Tone::Bad); } self.look_say = t; }
    /// Jamais pendant une connexion ou avec des changements pas enregistrés, sauf si on clique soi-même.
    pub fn install(&mut self, asked: bool) {
        if self.updating { return; }
        if !asked && (self.gate || self.dirty() || self.confirm.is_some() || self.ask != Ask::None) { return; }
        if asked && self.dirty() { return self.toast("Enregistre ou annule d’abord tes changements.", kit::Tone::Bad); }
        self.updating = true;
        self.out.push(Out::Install);
    }
    /// Des fichiers choisis, ou lâchés sur la fenêtre.
    pub fn files_in(&mut self, files: Files) {
        if files.is_empty() { return; }
        let to = std::mem::take(&mut self.picking);
        if self.route.view == "files" { self.send_files(files) } else if !to.is_empty() { self.take_image(&to, &files[0].1) }
    }
    pub fn image_in(&mut self, url: &str, img: Option<ColorImage>) {
        let Some(ctx) = &self.ctx else { return };
        self.images.insert(url.into(), match img { Some(i) => { let z = i.resolution(); Img::Ready(ctx.load_texture(url, i, egui::TextureOptions::LINEAR), z) } None => Img::Bad });
    }
    /// L'image si elle est là ; sinon elle est demandée, une seule fois.
    fn img(&mut self, url: &str, max: u32) -> Option<(TextureId, [usize; 2])> {
        if url.is_empty() { return None; }
        let key = if url.starts_with("data:") { use std::hash::{DefaultHasher, Hash, Hasher}; let mut h = DefaultHasher::new(); url.hash(&mut h); format!("data-{:x}@{max}", h.finish()) } else { format!("{url}@{max}") };
        match self.images.get(&key) {
            Some(Img::Ready(t, z)) => return Some((t.id(), *z)),
            Some(_) => return None,
            None => {}
        }
        // Le programme ne va chercher des images que chez Discord.
        if url.starts_with("https://cdn.discordapp.com/") || url.starts_with("https://media.discordapp.net/") {
            self.images.insert(key, Img::Wait);
            self.out.push(Out::Image { url: url.into(), max });
        } else if let Some(i) = images::data_url(url).and_then(|b| images::decode(&b, max)) {
            self.images.insert(key.clone(), Img::Wait);
            self.image_in(&key, Some(i));
        } else { self.images.insert(key, Img::Bad); }
        None
    }
    fn dark(&self) -> bool { self.set.set.get("theme").and_then(Value::as_str) != Some("clair") }
    fn put(&mut self, k: &str, v: Value) { if self.set.put(k, &v) { self.out.push(Out::Set(k.into(), v)); } }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn routes() {
        for h in ["#/overview", "#/bot/12/apercu", "#/bot/12/reglages/123456789012345678", "#/bot/12/reglages/123456789012345678/logs", "#/bot/12/config/-/profil", "#/manager/prix", "#/files/utils/un%20nom.js", "#/files"] { assert_eq!(Route::read(h).hash(), h); }
        assert_eq!(Route::read("#/bot/abc").view, "bots");
        assert_eq!(Route::read("").view, "overview");
        assert_eq!(Route::read("#/bot/3").tab, "apercu");
        assert_eq!(Route::read("#/files/%zz/a").path, "%zz/a");
    }
    fn app() -> App { App::new(Settings::default(), true, false, false) }
    fn answer(a: &mut App, path: &str, status: u16, v: Value) {
        let id = a.out.iter().find_map(|o| match o { Out::Http { id, path: p, .. } if p == path => Some(*id), _ => None }).unwrap_or_else(|| panic!("{path} pas demandé"));
        a.out.retain(|o| !matches!(o, Out::Http { id: x, .. } if *x == id));
        a.reply(id, status, v.to_string().as_bytes());
    }
    #[test]
    fn session_and_errors() {
        let mut a = app();
        a.boot();
        answer(&mut a, "/api/state", 200, json!({ "brand": "Glow Bots", "configured": true, "app": 1, "user": { "id": "1", "isOwner": true } }));
        assert!(a.owner());
        assert!(a.out.iter().any(|o| matches!(o, Out::Http { path, .. } if path == "/api/blacklist")));
        a.act("stop", 4);
        a.act("stop", 4);
        assert_eq!(a.out.iter().filter(|o| matches!(o, Out::Http { method: "POST", .. })).count(), 1, "un seul envoi pour deux clics");
        answer(&mut a, "/api/bots/4/stop", 400, json!({ "error": "Bot suspendu." }));
        assert_eq!(a.toasts.last().unwrap().text, "Bot suspendu.");
        answer(&mut a, "/api/overview", 401, json!({}));
        assert!(a.me.is_none() && a.bots.is_empty());
        a.boot();
        answer(&mut a, "/api/state", 502, json!({ "error": "Le manager ne répond pas." }));
        assert!(a.lost.is_some());
    }
    #[test]
    fn unsaved_changes_are_kept() {
        let mut a = app();
        a.route = Route::bot(1, "config");
        a.draft.insert("x".into(), json!(1));
        a.go(Route { section: "b".into(), ..a.route.clone() });
        assert!(a.confirm.is_none() && a.route.section == "b");
        a.go(Route::page("bots"));
        assert!(a.confirm.is_some() && a.route.view == "bot" && a.dirty());
        a.install(false);
        assert!(!a.updating);
        (a.confirm.take().unwrap().run)(&mut a);
        assert!(a.route.view == "bots" && !a.dirty());
    }
    #[test]
    fn first_login_opens_discord_once() {
        let mut a = App::new(Settings::default(), false, false, false);
        for _ in 0..2 { a.boot(); answer(&mut a, "/api/state", 200, json!({ "brand": "x", "configured": true, "app": 1 })); }
        assert_eq!(a.out.iter().filter(|o| matches!(o, Out::Login)).count(), 1);
    }
}
