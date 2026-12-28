//! Dessine l'appli dans des images PNG, sans Windows, pour l'essayer pendant qu'on la construit.
//! `cargo run --example apercu -- <dossier> <largeur> <hauteur> <thème> [étape]...`
//! Étapes : `#/bots` ouvre une page, `clic:Nom` clique, `droit:Nom` clic droit, `texte:…` écrit, `touche:Escape`, `molette:300`, `photo:nom` enregistre.
use egui::{pos2, vec2, Event, Modifiers, Pos2, Rect};
use glow::{app::settings::Settings, ui::{soft::Paint, images, kit, App, Out, Route}};
use std::{io::{Read, Write}, net::TcpStream, time::Instant};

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
    if !a.iter().any(|s| s.starts_with("mesure")) { ctx.enable_accesskit(); }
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
                x.paint.draw(Z, pw, ph, x.last.clone());
                let image = x.paint.image();
                println!("{arg} : peint en {:.0} ms", t.elapsed().as_secs_f64() * 1000.0);
                let px: Vec<u8> = image.iter().flat_map(|c| [c[2], c[1], c[0]]).collect();
                image::RgbImage::from_raw(pw as u32, ph as u32, px).unwrap().save(format!("{dir}/{arg}.png")).unwrap();
            }
            // Le temps d'une image quand la souris bouge, à la taille `largeur*zoom` : `mesure:1.25`. `defile:1.25` : quand la page défile.
            "mesure" | "defile" => {
                let z: f32 = arg.parse().unwrap();
                let (pw, ph) = ((w * z) as usize, (h * z) as usize);
                let mut t = [vec![], vec![], vec![], vec![]];
                for i in 0..40 {
                    let p = pos2(w * (0.05 + 0.02 * i as f32), h * (0.2 + 0.015 * i as f32));
                    let mut events = vec![Event::PointerMoved(p)];
                    if what == "defile" { events = vec![Event::PointerMoved(pos2(w * 0.7, h * 0.6)), Event::MouseWheel { unit: egui::MouseWheelUnit::Point, delta: vec2(0.0, if i / 10 % 2 == 0 { -30.0 } else { 30.0 }), phase: egui::TouchPhase::Move, source: egui::MouseWheelSource::Wheel, modifiers: Modifiers::NONE }]; }
                    let a = Instant::now();
                    let input = egui::RawInput { screen_rect: Some(Rect::from_min_size(Pos2::ZERO, x.size)), time: Some(x.time + i as f64 * 0.016), events, focused: true, viewports: std::iter::once((egui::ViewportId::ROOT, egui::ViewportInfo { native_pixels_per_point: Some(z), ..Default::default() })).collect(), ..Default::default() };
                    let app = &mut x.app;
                    let mut out = x.ctx.run_ui(input, |ui| app.frame(ui));
                    for (id, all) in &out.textures_delta.set { for d in all { x.paint.set(*id, d); } }
                    out.textures_delta.clear();
                    let b = Instant::now();
                    let list = x.ctx.tessellate(out.shapes, out.pixels_per_point);
                    let c = Instant::now();
                    let last = list.clone();
                    let c2 = Instant::now();
                    x.paint.draw(z, pw, ph, list);
                    let part = c2.elapsed();
                    // Tout repeindre, et vérifier que l'image est la même.
                    let mut clean = Paint::default();
                    clean.tex = x.paint.tex.clone();
                    clean.draw(z, pw, ph, last.clone());
                    let id = *clean.tex.keys().next().unwrap(); let kept = clean.tex[&id].clone(); clean.set(id, &egui::epaint::ImageDelta::full(egui::ColorImage::filled([1, 1], egui::Color32::WHITE), Default::default())); clean.tex.insert(id, kept);
                    let d = Instant::now();
                    clean.draw(z, pw, ph, last);
                    let full = d.elapsed();
                    assert!(clean.image() == x.paint.image(), "image différente");
                    for (k, v) in [b - a, c - b, part, full].into_iter().enumerate() { t[k].push(v.as_secs_f64() * 1000.0); }
                }
                x.time += 1.0;
                let m = t.map(|mut v| { v.sort_by(f64::total_cmp); (v[20], v[36]) });
                println!("{pw}x{ph} : interface {:.1}, triangles {:.1}, peinture {:.1} (lentes : {:.1}), tout repeindre {:.1} ms", m[0].0, m[1].0, m[2].0, m[2].1, m[3].0);
            }
            _ if s.starts_with('#') => { x.app.go(Route::read(s)); x.settle(); }
            _ => panic!("étape inconnue : {s}"),
        }
    }
    println!("image la plus lente : {:.1} ms", x.slow);
}
