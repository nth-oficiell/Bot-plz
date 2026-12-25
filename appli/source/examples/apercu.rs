//! Dessine l'appli dans des images PNG, sans Windows, pour l'essayer pendant qu'on la construit.
//! `cargo run --example apercu -- <dossier> <largeur> <hauteur> <thème> [étape]...`
//! Étapes : `#/bots` ouvre une page, `clic:Nom` clique, `droit:Nom` clic droit, `texte:…` écrit, `touche:Escape`, `molette:300`, `photo:nom` enregistre.
use egui::{epaint::{ImageDelta, Primitive}, pos2, vec2, Color32, Event, Modifiers, Pos2, Rect, TextureId};
use glow::{app::settings::Settings, ui::{soft::Paint, images, kit, App, Out, Route}};
use std::{collections::HashMap, io::{Read, Write}, net::TcpStream, time::Instant};

const HOST: &str = "127.0.0.1:4599";
const Z: f32 = 2.0;

fn http(method: &str, path: &str, body: Option<&str>, token: &str, client: bool) -> (u16, Vec<u8>) {
    let mut run = || -> std::io::Result<(u16, Vec<u8>)> {
        let mut s = TcpStream::connect(HOST)?;
        s.set_read_timeout(Some(std::time::Duration::from_secs(5)))?;
        let b = body.unwrap_or("");
        write!(s, "{method} {path} HTTP/1.0\r\nHost: {HOST}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nConnection: close\r\n{}Content-Length: {}\r\n\r\n{b}", if client { "X-Glow-View: client\r\n" } else { "" }, b.len())?;
        let mut v = vec![];
        s.read_to_end(&mut v)?;
        let k = v.windows(4).position(|w| w == b"\r\n\r\n").unwrap_or(v.len());
        let code = String::from_utf8_lossy(&v[..k]).split(' ').nth(1).and_then(|x| x.parse().ok()).unwrap_or(502);
        let body = v[(k + 4).min(v.len())..].to_vec();
        Ok((code, if String::from_utf8_lossy(&v[..k]).to_lowercase().contains("chunked") { unchunk(&body) } else { body }))
    };
    run().unwrap_or((502, r#"{"error":"Le manager ne répond pas."}"#.as_bytes().to_vec()))
}

fn unchunk(mut b: &[u8]) -> Vec<u8> {
    let mut out = vec![];
    while let Some(k) = b.windows(2).position(|w| w == b"\r\n") {
        let n = usize::from_str_radix(String::from_utf8_lossy(&b[..k]).trim(), 16).unwrap_or(0);
        if n == 0 || k + 2 + n > b.len() { break; }
        out.extend_from_slice(&b[k + 2..k + 2 + n]);
        b = &b[(k + 4 + n).min(b.len())..];
    }
    out
}
struct Host { app: App, ctx: egui::Context, paint: Paint, size: egui::Vec2, time: f64, token: String, mouse: Pos2, names: Vec<(String, Rect)>, last: Vec<egui::ClippedPrimitive>, banner: Vec<u8>, slow: f64 }
impl Host {
    fn step(&mut self, events: Vec<Event>, dt: f64) {
        self.time += dt;
        let input = egui::RawInput { screen_rect: Some(Rect::from_min_size(Pos2::ZERO, self.size)), time: Some(self.time), events, focused: true, viewports: std::iter::once((egui::ViewportId::ROOT, egui::ViewportInfo { native_pixels_per_point: Some(Z), ..Default::default() })).collect(), ..Default::default() };
        let t = Instant::now();
        let app = &mut self.app;
        let mut out = self.ctx.run_ui(input, |ui| app.frame(ui));
        for (id, all) in &out.textures_delta.set { for d in all { self.paint.set(*id, d); } }
        out.textures_delta.clear();
        if let Some(u) = &out.platform_output.accesskit_update {
            self.names = u.nodes.iter().filter_map(|(_, n)| { let b = n.bounds()?; let z = if self.ctx.pixels_per_point() > 0.0 { 1.0 } else { 1.0 }; Some((n.label().or(n.value())?.to_string(), Rect::from_min_max(pos2(b.x0 as f32 / z, b.y0 as f32 / z), pos2(b.x1 as f32 / z, b.y1 as f32 / z)))) }).collect();
        }
        self.last = self.ctx.tessellate(out.shapes, out.pixels_per_point);
        self.slow = self.slow.max(t.elapsed().as_secs_f64() * 1000.0);
        for o in std::mem::take(&mut self.app.out) { match o {
            Out::Http { id, method, path, body, client } => { let (c, mut b) = http(method, &path, body.as_deref(), &self.token, client);
                if path == "/api/state" && !self.banner.is_empty() { let mut v: serde_json::Value = serde_json::from_slice(&b).unwrap(); v["banner"] = "https://cdn.discordapp.com/banners/1/a.png".into(); b = v.to_string().into_bytes(); }
                if c >= 400 { println!("  {method} {path} : {c} {}", String::from_utf8_lossy(&b[..b.len().min(160)])); } self.app.reply(id, c, &b); }
            Out::Image { url, max } => { let i = if url.contains("banner") { images::decode(&self.banner, max) } else { None }; self.app.image_in(&format!("{url}@{max}"), i); }
            o => println!("  demande : {o:?}"),
        } }
    }
    fn settle(&mut self) { for _ in 0..14 { self.step(vec![], 0.05); } }
    fn find(&self, name: &str) -> Pos2 {
        let hit = self.names.iter().find(|x| x.0 == name).or_else(|| self.names.iter().find(|x| x.0.contains(name)));
        match hit { Some(x) => x.1.center(), None => { println!("PAS TROUVÉ : {name}\n{:?}", self.names.iter().map(|x| x.0.as_str()).collect::<Vec<_>>()); std::process::exit(1) } }
    }
    fn click(&mut self, at: Pos2, button: egui::PointerButton) {
        self.mouse = at;
        self.step(vec![Event::PointerMoved(at)], 0.05);
        for pressed in [true, false] { self.step(vec![Event::PointerButton { pos: at, button, pressed, modifiers: Modifiers::NONE }], 0.05); }
        self.settle();
    }
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, w, h, theme) = (&a[0], a[1].parse::<f32>().unwrap(), a[2].parse::<f32>().unwrap(), &a[3]);
    let read = |p: &str| std::fs::read(p).unwrap_or_default();
    let ctx = egui::Context::default();
    ctx.enable_accesskit();
    let inter = "/usr/share/fonts/opentype/inter/";
    ctx.set_fonts(kit::fonts(kit::Fonts { body: vec![read(&format!("{inter}Inter-Regular.otf")), read("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")], strong: Some(read(&format!("{inter}Inter-SemiBold.otf"))), mono: Some(read("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf")) }));
    let mut set = Settings::default();
    set.put("theme", &theme.as_str().into());
    if std::env::var("LANGUE").as_deref() == Ok("en") { set.put("langue", &"en".into()); }
    let token = String::from_utf8(http("GET", "/test/token", None, "", false).1).unwrap();
    let banner = std::env::var("BANNIERE").map(|p| read(&p)).unwrap_or_default();
    let mut x = Host { app: App::new(set, true, false, false), ctx, paint: Paint::default(), size: vec2(w, h), time: 1.0, token, mouse: Pos2::ZERO, names: vec![], last: vec![], banner, slow: 0.0 };
    x.app.boot();
    x.settle();
    for s in &a[4..] {
        let (what, arg) = s.split_once(':').unwrap_or((s, ""));
        match what {
            "clic" => { let p = x.find(arg); x.click(p, egui::PointerButton::Primary); }
            "droit" => { let p = x.find(arg); x.click(p, egui::PointerButton::Secondary); }
            "texte" => { x.step(vec![Event::Text(arg.into())], 0.05); x.settle(); }
            "touche" => { let (m, k) = arg.strip_prefix("Ctrl+").map(|k| (Modifiers::CTRL, k)).unwrap_or((Modifiers::NONE, arg)); let key = egui::Key::from_name(k).unwrap(); for pressed in [true, false] { x.step(vec![Event::Key { key, physical_key: None, pressed, repeat: false, modifiers: m }], 0.05); } x.settle(); }
            "molette" => { let p = pos2(w * 0.7, h * 0.6); x.step(vec![Event::PointerMoved(p), Event::MouseWheel { unit: egui::MouseWheelUnit::Point, delta: vec2(0.0, -arg.parse::<f32>().unwrap()), phase: egui::TouchPhase::Move, source: egui::MouseWheelSource::Wheel, modifiers: Modifiers::NONE }], 0.05); for _ in 0..3 { x.settle(); } }
            "photo" => {
                let (pw, ph) = ((w * Z) as usize, (h * Z) as usize);
                let t = Instant::now();
                let image = x.paint.draw(Z, pw, ph, &x.last);
                println!("{arg} : peint en {:.0} ms", t.elapsed().as_secs_f64() * 1000.0);
                let px: Vec<u8> = image.iter().flat_map(|c| c.map(|v| v.round().clamp(0.0, 255.0) as u8)).collect();
                image::RgbImage::from_raw(pw as u32, ph as u32, px).unwrap().save(format!("{dir}/{arg}.png")).unwrap();
            }
            _ if s.starts_with('#') => { x.app.go(Route::read(s)); x.settle(); }
            _ => panic!("étape inconnue : {s}"),
        }
    }
    println!("image la plus lente : {:.1} ms", x.slow);
}
