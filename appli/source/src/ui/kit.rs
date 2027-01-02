//! Le style de l'appli : couleurs, verre, icônes, boutons et champs.
//! Le verre est un vrai flou de ce qui est déjà peint dessous (voir soft.rs), courbé au bord, avec un reflet qui suit la lumière.

use egui::{epaint::{PathStroke, RectShape}, pos2, vec2, Align, Align2, Color32, CornerRadius, CursorIcon, FontFamily, FontId, Id, Margin, Painter, Pos2, Rect, Response, Sense, Shape, Stroke, StrokeKind, TextureId, Ui, Vec2};
use std::{cell::RefCell, collections::HashMap, sync::Arc};
use super::soft;


#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Skin {
    pub dark: bool, pub moving: bool,
    pub bg: Color32, pub text: Color32, pub text2: Color32, pub muted: Color32, pub accent: Color32, pub fill: Color32,
    pub ok: Color32, pub warn: Color32, pub bad: Color32,
    pub cell2: Color32, pub field: Color32, pub hover: Color32, pub on: Color32, pub line: Color32,
    pub back: TextureId,
}
pub const fn rgb(r: u8, g: u8, b: u8) -> Color32 { Color32::from_rgb(r, g, b) }
pub fn rgba(r: u8, g: u8, b: u8, a: f32) -> Color32 { Color32::from_rgba_unmultiplied(r, g, b, (a.clamp(0.0, 1.0) * 255.0).round() as u8) }
pub fn fade(c: Color32, a: f32) -> Color32 { c.gamma_multiply(a) }
pub fn mix(a: Color32, b: Color32, t: f32) -> Color32 { a.lerp_to_gamma(b, t) }

impl Skin {
    /// Les couleurs du site : « Aurore » (violet sombre) ou « Clair ». Les blocs dans un volet sont translucides : ils laissent passer le verre.
    pub fn new(dark: bool, moving: bool, back: TextureId) -> Skin {
        if dark {
            Skin { dark, moving, back, bg: rgb(14, 13, 26), text: rgb(250, 250, 252), text2: rgb(222, 221, 232), muted: rgb(199, 197, 215), accent: rgb(204, 195, 255), fill: rgb(106, 86, 224), ok: rgb(104, 236, 150), warn: rgb(255, 199, 116), bad: rgb(255, 180, 173),
                cell2: rgba(255, 255, 255, 0.075), field: rgba(6, 4, 22, 0.30), hover: rgba(255, 255, 255, 0.09), on: rgba(255, 255, 255, 0.19), line: rgba(255, 255, 255, 0.13) }
        } else {
            Skin { dark, moving, back, bg: rgb(236, 234, 248), text: rgb(24, 24, 30), text2: rgb(54, 53, 62), muted: rgb(80, 78, 92), accent: rgb(82, 54, 190), fill: rgb(107, 79, 216), ok: rgb(14, 92, 38), warn: rgb(122, 60, 0), bad: rgb(168, 0, 22),
                cell2: rgba(255, 255, 255, 0.42), field: rgba(255, 255, 255, 0.62), hover: rgba(255, 255, 255, 0.40), on: rgba(255, 255, 255, 0.80), line: rgba(40, 30, 90, 0.13) }
        }
    }
}
fn skin_id() -> Id { Id::unique("glow-skin") }
pub fn set_skin(ctx: &egui::Context, s: Skin) {
    if ctx.data(|d| d.get_temp::<Skin>(skin_id())) == Some(s) { return; }
    ctx.data_mut(|d| d.insert_temp(skin_id(), s));
    ctx.set_theme(if s.dark { egui::Theme::Dark } else { egui::Theme::Light });
    ctx.all_styles_mut(|st| {
        st.spacing.item_spacing = vec2(8.0, 8.0);
        st.spacing.interact_size = vec2(20.0, 20.0);
        st.spacing.scroll = egui::style::ScrollStyle { bar_width: 8.0, floating_width: 5.0, bar_outer_margin: 2.0, dormant_handle_opacity: 0.35, active_handle_opacity: 0.55, interact_handle_opacity: 0.85, dormant_background_opacity: 0.0, active_background_opacity: 0.0, interact_background_opacity: 0.0, foreground_color: true, ..egui::style::ScrollStyle::floating() };
        st.interaction.selectable_labels = false;
        st.interaction.tooltip_delay = 0.35;
        st.animation_time = if s.moving { 0.16 } else { 0.0 };
        st.scroll_animation = if s.moving { Default::default() } else { egui::style::ScrollAnimation::none() };
        let v = &mut st.visuals;
        v.override_text_color = Some(s.text);
        v.selection.bg_fill = if s.dark { rgba(140, 120, 255, 0.55) } else { rgba(120, 96, 230, 0.32) };
        v.selection.stroke = Stroke::new(1.0, s.text);
        v.text_cursor.stroke = Stroke::new(2.0, s.accent);
        v.panel_fill = Color32::TRANSPARENT;
        v.window_shadow = egui::Shadow::NONE;
        v.popup_shadow = egui::Shadow::NONE;
        let hand = if s.dark { rgb(170, 165, 205) } else { rgb(120, 112, 160) };
        for w in [&mut v.widgets.inactive, &mut v.widgets.hovered, &mut v.widgets.active, &mut v.widgets.noninteractive, &mut v.widgets.open] { w.fg_stroke.color = hand; w.bg_stroke = Stroke::NONE; w.expansion = 0.0; }
    });
}
pub fn skin(ctx: &egui::Context) -> Skin { ctx.data(|d| d.get_temp(skin_id())).unwrap_or_else(|| Skin::new(true, false, TextureId::default())) }
pub fn sk(ui: &Ui) -> Skin { skin(ui.ctx()) }

// ------------------------------------------------------------------ polices

pub fn title(size: f32) -> FontId { FontId::new(size, FontFamily::Name("titre".into())) }
pub fn fun(size: f32) -> FontId { FontId::new(size, FontFamily::Name("fun".into())) }
pub fn strong(size: f32) -> FontId { FontId::new(size, FontFamily::Name("fort".into())) }
pub fn body(size: f32) -> FontId { FontId::new(size, FontFamily::Proportional) }
pub fn mono(size: f32) -> FontId { FontId::new(size, FontFamily::Monospace) }

/// Les polices de Windows sont lues sur le PC ; Fredoka, pour les titres, est dans l'appli.
#[derive(Default)]
pub struct Fonts { pub body: Vec<Vec<u8>>, pub strong: Option<Vec<u8>>, pub mono: Option<Vec<u8>> }
pub fn fonts(f: Fonts) -> egui::FontDefinitions {
    let mut d = egui::FontDefinitions::empty();
    let mut put = |n: &str, b: egui::FontData| { d.font_data.insert(n.into(), Arc::new(b)); n.to_string() };
    let soft = put("fredoka-500", egui::FontData::from_static(include_bytes!("../../res/polices/fredoka-500.ttf")));
    let big = put("fredoka-600", egui::FontData::from_static(include_bytes!("../../res/polices/fredoka-600.ttf")));
    let base: Vec<String> = f.body.into_iter().enumerate().map(|(i, b)| put(&format!("texte-{i}"), egui::FontData::from_owned(b))).collect();
    let bold = f.strong.map(|b| put("fort", egui::FontData::from_owned(b)));
    let fixed = f.mono.map(|b| put("fixe", egui::FontData::from_owned(b)));
    let chain = |head: Option<&String>| head.into_iter().chain(&base).chain([&soft]).cloned().collect::<Vec<_>>();
    d.families.insert(FontFamily::Proportional, chain(None));
    d.families.insert(FontFamily::Monospace, chain(fixed.as_ref()));
    d.families.insert(FontFamily::Name("fort".into()), chain(bold.as_ref()));
    d.families.insert(FontFamily::Name("fun".into()), chain(Some(&soft)));
    d.families.insert(FontFamily::Name("titre".into()), chain(Some(&big)));
    d
}

// ------------------------------------------------------------------ fond

const FW: usize = 192;
const FH: usize = 120;
/// Le fond quand le serveur n'a pas de bannière : l'aurore violette, assez vive pour se voir dans le verre.
pub fn backdrop(dark: bool) -> egui::ColorImage {
    let k = Skin::new(dark, false, TextureId::default());
    let bg = [k.bg.r() as f32, k.bg.g() as f32, k.bg.b() as f32];
    let glow: [([f32; 2], [f32; 2], [f32; 3], f32); 4] = [
        ([0.10, 0.12], [0.58, 0.62], [124.0, 92.0, 255.0], 0.80), ([0.92, 0.08], [0.50, 0.56], [22.0, 168.0, 214.0], 0.66), ([0.74, 0.96], [0.60, 0.58], [226.0, 62.0, 146.0], 0.62), ([0.16, 0.98], [0.44, 0.46], [66.0, 84.0, 226.0], 0.55),
    ];
    let px = (0..FW * FH).map(|q| {
        let (x, y) = (((q % FW) as f32 + 0.5) / FW as f32, ((q / FW) as f32 + 0.5) / FH as f32);
        let mut c = bg;
        for (o, r, col, a) in &glow {
            let f = (1.0 - (((x - o[0]) / r[0]).powi(2) + ((y - o[1]) / r[1]).powi(2)).sqrt()).clamp(0.0, 1.0);
            let f = f * f * (3.0 - 2.0 * f) * a;
            for k in 0..3 { c[k] += (col[k] - c[k]) * f; }
        }
        rgb(c[0].round() as u8, c[1].round() as u8, c[2].round() as u8)
    }).collect();
    egui::ColorImage::new([FW, FH], px)
}
/// La bannière du serveur en fond d'écran, sur toute la fenêtre, un peu voilée pour que le texte posé dessus se lise.
pub fn paint_banner(p: &Painter, r: Rect, tex: TextureId, size: [usize; 2]) {
    let (w, h) = (size[0] as f32, size[1] as f32);
    let z = (r.width() / w).max(r.height() / h);
    let (u, v) = (r.width() / z / w / 2.0, r.height() / z / h / 2.0);
    // Le voile est dans la couleur des sommets : une seule passe. Le thème clair ajoute du blanc par-dessus.
    let dark = skin(p.ctx()).dark;
    let mut m = egui::Mesh::with_texture(tex);
    for y in [0.0, 1.0] { for x in [0.0, 1.0] {
        let g = if dark { if y == 0.0 { 124 } else { 134 } } else { 255 };
        m.vertices.push(egui::epaint::Vertex { pos: pos2(r.left() + r.width() * x, r.top() + r.height() * y), uv: pos2(0.5 + u * (2.0 * x - 1.0), 0.5 + v * (2.0 * y - 1.0)), color: Color32::from_gray(g) });
    } }
    m.indices.extend([0, 1, 2, 1, 3, 2]);
    p.add(Shape::mesh(m));
    if !dark { p.rect_filled(r, 0.0, rgba(255, 255, 255, 0.66)); }
}

/// La partie du fond qui est sous ce rectangle.
fn behind(ctx: &egui::Context, r: Rect) -> Rect {
    let s = ctx.viewport_rect();
    Rect::from_min_max(pos2((r.left() - s.left()) / s.width(), (r.top() - s.top()) / s.height()), pos2((r.right() - s.left()) / s.width(), (r.bottom() - s.top()) / s.height()))
}
pub fn paint_back(p: &Painter, r: Rect) { let s = skin(p.ctx()); p.add(RectShape::filled(r, 0.0, Color32::WHITE).with_texture(s.back, behind(p.ctx(), r))); }

// ------------------------------------------------------------------ verre

fn radius(r: Rect, k: f32) -> f32 { k.min(r.width() / 2.0).min(r.height() / 2.0) }
fn cr(k: f32) -> CornerRadius { CornerRadius::same(k.round().clamp(0.0, 255.0) as u8) }

/// Le tour d'un rectangle arrondi : chaque point avec sa direction vers l'extérieur.
fn contour(r: Rect, k: f32) -> Vec<(Pos2, Vec2)> {
    const ARC: usize = 9;
    const SIDE: usize = 6;
    let c = r.shrink(k);
    let mut out: Vec<(Pos2, Vec2)> = Vec::with_capacity(4 * (ARC + SIDE));
    for (q, o) in [c.left_top(), c.right_top(), c.right_bottom(), c.left_bottom()].into_iter().enumerate() {
        let at = |j: usize| { let a = std::f32::consts::FRAC_PI_2 * (q as f32 + 2.0 + j as f32 / (ARC - 1) as f32); let n = vec2(a.cos(), a.sin()); (o + n * k, n) };
        if let Some(&(from, _)) = out.last() { let (to, n) = at(0); for j in 1..SIDE { out.push((from.lerp(to, j as f32 / SIDE as f32), n)); } }
        out.extend((0..ARC).map(at));
    }
    let ((from, n), to) = (out[out.len() - 1], out[0].0);
    for j in 1..SIDE { out.push((from.lerp(to, j as f32 / SIDE as f32), n)); }
    out
}
/// Des anneaux emboîtés, collés deux par deux ; `full` remplit le milieu du dernier.
fn rings(tex: TextureId, all: &[Vec<egui::epaint::Vertex>], full: bool) -> Shape {
    let mut m = egui::Mesh::with_texture(tex);
    let n = all[0].len() as u32;
    for a in all { m.vertices.extend_from_slice(a); }
    for ring in 1..all.len() as u32 { for i in 0..n {
        let (a, b, j) = ((ring - 1) * n, ring * n, (i + 1) % n);
        m.indices.extend([a + i, a + j, b + i, a + j, b + j, b + i]);
    } }
    if full { let b = (all.len() as u32 - 1) * n; for i in 1..n - 1 { m.indices.extend([b, b + i, b + i + 1]); } }
    Shape::mesh(m)
}
fn dot(pos: Pos2, uv: Pos2, color: Color32) -> egui::epaint::Vertex { egui::epaint::Vertex { pos, uv, color } }
/// Le reflet du bord : vif en haut à gauche et en bas à droite, presque rien entre les deux, comme sur un iPhone.
fn shine(r: Rect, k: f32, wide: f32, force: f32) -> Shape {
    let pts = contour(r, k);
    let lit = |p: Pos2| { let t = ((p.x - r.left()) / r.width().max(1.0) + (p.y - r.top()) / r.height().max(1.0)) / 2.0; let e = (2.0 * t - 1.0).abs().powf(1.8); (0.16 + if t < 0.5 { 0.66 } else { 0.44 } * e) * force };
    let ring = |d: f32, a: f32| pts.iter().map(|(p, n)| dot(*p - *n * d, egui::epaint::WHITE_UV, rgba(255, 255, 255, a * lit(*p)))).collect::<Vec<_>>();
    rings(TextureId::default(), &[ring(-0.3, 0.0), ring(0.3, 1.0), ring(wide, 1.0), ring(wide + 0.7, 0.0)], false)
}
/// Une plaque de verre : ce qui est dessous, flou, et comprimé près du bord comme à travers une lentille.
pub fn sheet(ctx: &egui::Context, r: Rect, k: f32, tex: TextureId) -> Shape {
    let s = ctx.viewport_rect();
    let k = radius(r, k);
    let pts = contour(r, k);
    let deep = (k * 0.8).min(16.0);
    let uv = |p: Pos2| pos2((p.x - s.left()) / s.width(), (p.y - s.top()) / s.height());
    let ring = |d: f32, bend: f32, c: Color32| pts.iter().map(|(p, n)| dot(*p - *n * d, uv(*p - *n * d + *n * bend), c)).collect::<Vec<_>>();
    let w = Color32::WHITE;
    rings(tex, &[ring(-0.3, 26.0, Color32::TRANSPARENT), ring(0.3, 26.0, w), ring(deep * 0.45, 8.0, w), ring(deep, 0.0, w)], true)
}
/// Un filet de lumière, pour ce qui a sa propre couleur.
pub fn rim(r: Rect, k: f32) -> Shape { shine(r, radius(r, k), 0.8, 0.75) }
pub fn shadow(r: Rect, k: f32, dy: f32, blur: f32, c: Color32) -> Shape { RectShape::filled(r.translate(vec2(0.0, dy)).expand(1.0), cr(k), c).with_blur_width(blur).into() }

#[derive(Clone, Copy, PartialEq)]
pub enum Glass { Card, Inner, Float, On }
/// Un volet de verre : carte, bloc dans une carte, volet posé par-dessus tout, ligne choisie.
pub fn glass(ctx: &egui::Context, r: Rect, k: f32, kind: Glass) -> Vec<Shape> {
    let s = skin(ctx);
    let k = radius(r, k);
    let fill = |c| -> Shape { RectShape::filled(r, cr(k), c).into() };
    let dim = |a: f32| if s.dark { rgba(4, 2, 20, a) } else { rgba(60, 45, 130, a * 0.45) };
    let force = if s.dark { 0.85 } else { 1.2 };
    match kind {
        Glass::Card => vec![shadow(r, k, 6.0, 26.0, dim(0.28)), sheet(ctx, r, k, soft::under(s.dark, false)), shine(r, k, 1.1, force)],
        Glass::Inner => vec![fill(s.cell2), shine(r, k, 0.6, force * 0.35)],
        Glass::On => vec![fill(s.on), shine(r, k, 0.8, force * 0.8)],
        Glass::Float => vec![shadow(r, k, 14.0, 60.0, dim(0.55)), sheet(ctx, r, k, soft::under(s.dark, true)), shine(r, k, 1.2, force * 1.1)],
    }
}
/// Le contenu d'abord, puis le verre glissé dessous à la bonne taille.
pub fn boxed<R>(ui: &mut Ui, kind: Glass, k: f32, pad: impl Into<Margin>, add: impl FnOnce(&mut Ui) -> R) -> egui::InnerResponse<R> {
    let at = ui.painter().add(Shape::Noop);
    let r = egui::Frame::NONE.inner_margin(pad).show(ui, |ui| { ui.set_min_width(ui.available_width()); add(ui) });
    let g = glass(ui.ctx(), r.response.rect, k, kind);
    ui.painter().set(at, Shape::Vec(g));
    r
}
pub fn card<R>(ui: &mut Ui, name: &str, add: impl FnOnce(&mut Ui) -> R) -> R {
    let r = boxed(ui, Glass::Card, 26.0, 20.0, |ui| {
        ui.spacing_mut().item_spacing.y = 10.0;
        if !name.is_empty() { heading(ui, name); ui.add_space(2.0); }
        add(ui)
    }).inner;
    ui.add_space(8.0);
    r
}
pub fn row_box<R>(ui: &mut Ui, add: impl FnOnce(&mut Ui) -> R) -> R { boxed(ui, Glass::Inner, 18.0, Margin::symmetric(14, 11), add).inner }

// ------------------------------------------------------------------ textes

pub fn heading(ui: &mut Ui, t: &str) -> Response { let t = &*super::lang::tr(t); let c = sk(ui).text; let r = ui.add(egui::Label::new(egui::RichText::new(t).font(title(17.0)).color(c))); r.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Label, true, t)); r }
pub fn text(ui: &mut Ui, t: impl Into<String>, f: FontId, c: Color32) -> Response { let t: String = t.into(); let t = super::lang::tr(&t).into_owned(); ui.add(egui::Label::new(egui::RichText::new(t).font(f).color(c)).wrap()) }
pub fn hint(ui: &mut Ui, t: impl Into<String>) -> Response { let c = sk(ui).muted; text(ui, t, body(13.0), c) }
/// Une seule ligne, coupée par « … ».
pub fn line(ui: &mut Ui, t: impl Into<String>, f: FontId, c: Color32) -> Response { let t: String = t.into(); let t = super::lang::tr(&t).into_owned(); ui.add(egui::Label::new(egui::RichText::new(t).font(f).color(c)).truncate()) }
pub fn sized(ctx: &egui::Context, t: &str, f: FontId) -> Vec2 { let t = super::lang::tr(t); ctx.fonts_mut(|x| x.layout_no_wrap(t.into_owned(), f, Color32::WHITE).size()) }
/// Écrit dans un rectangle, coupé par « … » s'il est trop long.
pub fn put_text(p: &Painter, r: Rect, al: Align2, t: &str, f: FontId, c: Color32) -> Rect {
    let t = &*super::lang::tr(t);
    let mut job = egui::text::LayoutJob::simple_singleline(t.replace('\n', " "), f, c);
    job.wrap = egui::text::TextWrapping { max_width: r.width().max(0.0), max_rows: 1, break_anywhere: true, overflow_character: Some('…') };
    let g = p.layout_job(job);
    let o = al.align_size_within_rect(g.size(), r);
    p.galley(o.min, g, c);
    o
}

// ------------------------------------------------------------------ icônes

pub mod ico {
    pub const HOME: &str = "M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z";
    pub const BOT: &str = "M5 9h14v10H5zM12 9V5M9 14h.01M15 14h.01M2.5 13v3M21.5 13v3";
    pub const SERVER: &str = "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01";
    pub const LIVE: &str = "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c.6-7 12.4-7 13 0M16 4.5a3.5 3.5 0 010 6M18 14c2.2.8 3.3 3 3.5 6";
    pub const PULSE: &str = "M3 12h4l3-8 4 16 3-8h4";
    pub const ERROR: &str = "M12 3l10 18H2zM12 10v5M12 18h.01";
    pub const CLOCK: &str = "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l4 2";
    pub const BLOCK: &str = "M12 3a9 9 0 100 18 9 9 0 000-18zM6 6l12 12";
    pub const FOLDER: &str = "M3 6h7l2 3h9v10H3z";
    pub const FILE: &str = "M6 3h8l4 4v14H6zM14 3v5h4";
    pub const PICTURE: &str = "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M8 9h.01";
    pub const SALES: &str = "M4 20V10M10 20V4M16 20v-7M21 20H3";
    pub const CUBE: &str = "M12 3l7 4v10l-7 4-7-4V7zM12 12l7-4M12 12v9M12 12L5 8";
    pub const STAR: &str = "M12 3l2.4 5.6L20 9.3l-4.4 3.9 1.3 5.9L12 16l-4.9 3.1 1.3-5.9L4 9.3l5.6-.7z";
    pub const SLIDERS: &str = "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5";
    pub const USER: &str = "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-8 15-8 16 0";
    pub const PLAY: &str = "M8 5l11 7-11 7z";
    pub const STOP: &str = "M7 7h10v10H7z";
    pub const TURN: &str = "M20 11a8 8 0 10-2 6M20 5v6h-6";
    pub const SEARCH: &str = "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.5-3.5";
    pub const CLOSE: &str = "M6 6l12 12M18 6L6 18";
    pub const DOWN: &str = "M6 9l6 6 6-6";
    pub const RIGHT: &str = "M9 6l6 6-6 6";
    pub const CHECK: &str = "M5 12.5l4.5 4.5L19 7.5";
    pub const PEN: &str = "M4 20h4L19 9l-4-4L4 16zM13 7l4 4";
    pub const COPY: &str = "M9 9h11v11H9zM5 15H4V4h11v1";
    pub const SAVE: &str = "M12 4v11M7 11l5 5 5-5M5 20h14";
    pub const TRASH: &str = "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M11 11v5M13 11v5";
    pub const PLUS: &str = "M12 5v14M5 12h14";
    pub const EYE: &str = "M2.5 12c4-7.5 15-7.5 19 0-4 7.5-15 7.5-19 0zM12 9a3 3 0 100 6 3 3 0 000-6z";
}
type Lines = std::rc::Rc<Vec<(Vec<Pos2>, bool)>>;
thread_local! { static PATHS: RefCell<HashMap<&'static str, Lines>> = RefCell::new(HashMap::new()); }

/// Lit un dessin SVG (M L H V C A Z), dans un carré de 24.
fn path(d: &'static str) -> Lines {
    if let Some(l) = PATHS.with(|p| p.borrow().get(d).cloned()) { return l; }
    let b = d.as_bytes();
    let (mut i, mut cmd, mut at, mut start) = (0, b'M', Pos2::ZERO, Pos2::ZERO);
    let mut out: Vec<(Vec<Pos2>, bool)> = vec![];
    fn gap(b: &[u8], i: &mut usize) { while *i < b.len() && (b[*i] == b' ' || b[*i] == b',') { *i += 1; } }
    fn num(b: &[u8], i: &mut usize) -> f32 {
        gap(b, i);
        let a = *i;
        if *i < b.len() && b[*i] == b'-' { *i += 1; }
        let mut dot = false;
        while *i < b.len() && (b[*i].is_ascii_digit() || (b[*i] == b'.' && !dot)) { dot |= b[*i] == b'.'; *i += 1; }
        if a == *i { *i += 1; return 0.0; }
        std::str::from_utf8(&b[a..*i]).unwrap_or("0").parse().unwrap_or(0.0)
    }
    fn push(p: Pos2, at: &mut Pos2, out: &mut [(Vec<Pos2>, bool)]) { if let Some(l) = out.last_mut() { l.0.push(p); } *at = p; }
    fn flag(b: &[u8], i: &mut usize) -> bool { gap(b, i); let f = b.get(*i) == Some(&b'1'); *i += 1; f }
    while i < b.len() {
        gap(b, &mut i);
        if i >= b.len() { break; }
        if b[i].is_ascii_alphabetic() { cmd = b[i]; i += 1; }
        let rel = cmd.is_ascii_lowercase();
        let o = if rel { at.to_vec2() } else { Vec2::ZERO };
        
        match cmd.to_ascii_uppercase() {
            b'M' => { let p = pos2(num(b, &mut i), num(b, &mut i)) + o; at = p; start = p; out.push((vec![p], false)); cmd = if rel { b'l' } else { b'L' }; }
            b'L' => { let p = pos2(num(b, &mut i), num(b, &mut i)) + o; push(p, &mut at, &mut out); }
            b'H' => { let p = pos2(num(b, &mut i) + o.x, at.y); push(p, &mut at, &mut out); }
            b'V' => { let p = pos2(at.x, num(b, &mut i) + o.y); push(p, &mut at, &mut out); }
            b'C' => {
                let a = at;
                let mut q = || pos2(num(b, &mut i), num(b, &mut i)) + o;
                let (p1, p2, p3) = (q(), q(), q());
                for k in 1..=14 { let t = k as f32 / 14.0; let u = 1.0 - t; let p = a.to_vec2() * (u * u * u) + p1.to_vec2() * (3.0 * u * u * t) + p2.to_vec2() * (3.0 * u * t * t) + p3.to_vec2() * (t * t * t); push(p.to_pos2(), &mut at, &mut out); }
            }
            b'A' => {
                let r = num(b, &mut i); num(b, &mut i); num(b, &mut i);
                let (large, sweep) = (flag(b, &mut i), flag(b, &mut i));
                let (a, z) = (at, pos2(num(b, &mut i), num(b, &mut i)) + o);
                let d = z - a;
                let half = d.length() / 2.0;
                let r = r.max(half);
                let h = (r * r - half * half).max(0.0).sqrt() * if large == sweep { -1.0 } else { 1.0 };
                let c = a + d / 2.0 + vec2(-d.y, d.x) / (2.0 * half.max(0.0001)) * h;
                let (t0, mut t1) = ((a - c).angle(), (z - c).angle());
                let full = std::f32::consts::TAU;
                if sweep { while t1 < t0 { t1 += full; } } else { while t1 > t0 { t1 -= full; } }
                for k in 1..=24 { let t = t0 + (t1 - t0) * k as f32 / 24.0; push(c + vec2(t.cos(), t.sin()) * r, &mut at, &mut out); }
            }
            _ => { if let Some(l) = out.last_mut() { l.1 = true; } at = start; }
        }
    }
    let l = std::rc::Rc::new(out);
    PATHS.with(|p| p.borrow_mut().insert(d, l.clone()));
    l
}
pub fn icon(p: &Painter, d: &'static str, r: Rect, c: Color32, w: f32) {
    let z = r.width() / 24.0;
    for (l, closed) in path(d).iter() {
        let pts: Vec<Pos2> = l.iter().map(|q| r.min + q.to_vec2() * z).collect();
        // Un point : le « .01 » des dessins.
        if pts.len() == 2 && pts[0].distance(pts[1]) < 0.3 { p.circle_filled(pts[0], w * 0.75, c); continue; }
        if *closed { p.add(Shape::closed_line(pts, PathStroke::new(w, c))); continue; }
        for e in [pts[0], pts[pts.len() - 1]] { p.circle_filled(e, w / 2.0, c); }
        p.add(Shape::line(pts, PathStroke::new(w, c)));
    }
}
/// La pastille de couleur derrière une icône, comme dans les réglages d'iOS.
pub fn tile(p: &Painter, d: &'static str, r: Rect, c: Color32) {
    let k = r.width() * 0.31;
    p.add(RectShape::filled(r, cr(k), c));
    p.add(rim(r, k));
    icon(p, d, r.shrink(r.width() * 0.19), Color32::WHITE, r.width() * 0.066);
}

// ------------------------------------------------------------------ boutons

#[derive(Clone, Copy, PartialEq)]
pub enum Look { Plain, Primary, Danger, Ghost, White, Clear }
pub struct Btn<'a> { text: &'a str, look: Look, small: bool, icon: Option<&'static str>, on: bool, name: Option<String>, wide: f32 }
pub fn btn(text: &str) -> Btn<'_> { Btn { text, look: Look::Plain, small: false, icon: None, on: true, name: None, wide: 0.0 } }
impl<'a> Btn<'a> {
    pub fn look(mut self, l: Look) -> Self { self.look = l; self }
    pub fn primary(self) -> Self { self.look(Look::Primary) }
    pub fn danger(self) -> Self { self.look(Look::Danger) }
    pub fn ghost(self) -> Self { self.look(Look::Ghost) }
    pub fn small(mut self) -> Self { self.small = true; self }
    pub fn icon(mut self, d: &'static str) -> Self { self.icon = Some(d); self }
    pub fn enabled(mut self, on: bool) -> Self { self.on = on; self }
    /// Ce que lit un lecteur d'écran, si le texte seul ne suffit pas.
    pub fn name(mut self, t: impl Into<String>) -> Self { self.name = Some(t.into()); self }
    pub fn wide(mut self, w: f32) -> Self { self.wide = w; self }
    pub fn size(&self, ctx: &egui::Context) -> Vec2 {
        let (h, f, pad) = if self.small { (30.0, 13.0, 14.0) } else { (36.0, 14.0, 18.0) };
        let w = if self.text.is_empty() { 0.0 } else { sized(ctx, self.text, fun(f)).x };
        let i = if self.icon.is_some() { 17.0 + if w > 0.0 { 7.0 } else { 0.0 } } else { 0.0 };
        vec2(if w == 0.0 { h } else { w + i + pad * 2.0 }.max(self.wide), h)
    }
    pub fn show(self, ui: &mut Ui) -> Response { let z = self.size(ui.ctx()); let (r, resp) = ui.allocate_exact_size(z, if self.on { Sense::click() } else { Sense::hover() }); self.paint(ui, r, resp) }
    pub fn put(self, ui: &mut Ui, r: Rect) -> Response { let resp = ui.interact(r, ui.scope_id().with(("btn", self.text, self.icon, r.min.x as i32, self.name.as_deref())), if self.on { Sense::click() } else { Sense::hover() }); self.paint(ui, r, resp) }
    fn paint(self, ui: &Ui, r: Rect, resp: Response) -> Response {
        let s = sk(ui);
        let label = self.name.clone().unwrap_or_else(|| self.text.to_string());
        let on = self.on;
        resp.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Button, on, &label));
        let resp = if on { resp.on_hover_cursor(CursorIcon::PointingHand) } else { resp };
        if !ui.is_rect_visible(r) { return resp; }
        let ctx = ui.ctx();
        let h = ctx.animate_bool_with_time(resp.id.with("h"), resp.hovered() && on, if s.moving { 0.14 } else { 0.0 });
        let d = ctx.animate_bool_with_time(resp.id.with("d"), resp.is_pointer_button_down_on() && on, if s.moving { 0.09 } else { 0.0 });
        let r = Rect::from_center_size(r.center(), r.size() * (1.0 - 0.045 * d));
        let k = r.height() / 2.0;
        let a = if on { 1.0 } else { 0.45 };
        let mut p = ui.painter().clone();
        p.set_opacity(p.opacity() * a);
        let c = match self.look {
            Look::Primary => {
                let g = gradient(ctx);
                if h > 0.0 { p.add(shadow(r, k, 6.0, 18.0, fade(s.accent, 0.35 * h))); }
                p.add(RectShape::filled(r, cr(k), Color32::WHITE).with_texture(g, Rect::from_min_max(pos2(0.25, 0.0), pos2(0.75, 1.0))));
                p.add(shine(r, k, 1.0, 1.1));
                rgb(20, 18, 43)
            }
            Look::White => { p.add(shadow(r, k, 3.0, 12.0, rgba(10, 4, 50, 0.30))); p.add(RectShape::filled(r, cr(k), mix(rgb(255, 255, 255), rgb(226, 220, 255), h))); rgb(52, 36, 150) }
            // Sur la carte violette : du verre sombre, texte blanc dans les deux thèmes.
            Look::Clear => { p.add(RectShape::filled(r, cr(k), mix(rgba(20, 10, 70, 0.42), rgba(20, 10, 70, 0.62), h))); p.add(rim(r, k)); Color32::WHITE }
            Look::Ghost => { if h > 0.0 { p.add(RectShape::filled(r, cr(k), fade(s.hover, h))); } s.text2 }
            _ => {
                p.add(RectShape::filled(r, cr(k), if self.look == Look::Danger { fade(s.bad, 0.13 + 0.09 * h) } else { mix(if s.dark { rgba(255, 255, 255, 0.13) } else { rgba(255, 255, 255, 0.55) }, s.on, h) }));
                p.add(shine(r, k, 0.8, if s.dark { 0.7 } else { 1.1 }));
                if self.look == Look::Danger { s.bad } else { s.text }
            }
        };
        let f = if self.small { 13.0 } else { 14.0 };
        let wt = if self.text.is_empty() { 0.0 } else { sized(ctx, self.text, fun(f)).x.min(r.width() - 16.0) };
        let wi = if self.icon.is_some() { 17.0 } else { 0.0 };
        let mut x = r.center().x - (wt + wi + if wt > 0.0 && wi > 0.0 { 7.0 } else { 0.0 }) / 2.0;
        if let Some(d) = self.icon { icon(&p, d, Rect::from_center_size(pos2(x + 8.5, r.center().y), Vec2::splat(17.0)), c, 1.6); x += 24.0; }
        if wt > 0.0 { put_text(&p, Rect::from_min_max(pos2(x, r.top()), pos2(x + wt + 1.0, r.bottom())), Align2::LEFT_CENTER, self.text, fun(f), c); }
        focus(&p, &resp, r, k);
        resp
    }
}
/// Le dégradé lilas et cyan des boutons principaux.
fn gradient(ctx: &egui::Context) -> TextureId {
    let id = Id::unique("degrade");
    if let Some(t) = ctx.data(|d| d.get_temp::<egui::TextureHandle>(id)) { return t.id(); }
    let t = ctx.load_texture("degrade", egui::ColorImage::new([2, 1], vec![rgb(169, 156, 255), rgb(103, 232, 249)]), egui::TextureOptions::LINEAR);
    let n = t.id();
    ctx.data_mut(|d| d.insert_temp(id, t));
    n
}
/// Le tour visible quand on se déplace au clavier.
pub fn focus(p: &Painter, resp: &Response, r: Rect, k: f32) {
    if resp.has_focus() && resp.ctx.memory(|m| m.has_focus(resp.id)) && resp.ctx.data(|d| d.get_temp::<bool>(Id::unique("clavier")).unwrap_or(false)) {
        p.add(RectShape::stroke(r.expand(2.5), cr(k + 2.5), Stroke::new(2.5, skin(p.ctx()).accent), StrokeKind::Middle));
    }
}
/// Une zone qu'on peut toucher et qui dit son nom.
pub fn hit(ui: &Ui, r: Rect, id: impl std::hash::Hash + std::fmt::Debug, name: &str, chosen: bool) -> Response {
    let resp = ui.interact(r, ui.scope_id().with(id), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
    resp.widget_info(|| egui::WidgetInfo::selected(egui::Role::Button, true, chosen, name));
    resp
}
pub fn warmth(ui: &Ui, resp: &Response) -> f32 { ui.ctx().animate_bool_with_time(resp.id.with("h"), resp.hovered(), if sk(ui).moving { 0.14 } else { 0.0 }) }

/// Des boutons alignés, qui passent à la ligne si besoin.
pub fn wrap<R>(ui: &mut Ui, add: impl FnOnce(&mut Ui) -> R) -> R { ui.horizontal_wrapped(|ui| { ui.spacing_mut().item_spacing = vec2(8.0, 8.0); add(ui) }).inner }
pub fn right<R>(ui: &mut Ui, add: impl FnOnce(&mut Ui) -> R) -> R { ui.with_layout(egui::Layout::right_to_left(Align::Center), add).inner }

pub fn switch(ui: &mut Ui, on: &mut bool, name: &str, enabled: bool) -> Response {
    let (r, mut resp) = ui.allocate_exact_size(vec2(50.0, 30.0), if enabled { Sense::click() } else { Sense::hover() });
    if resp.clicked() { *on = !*on; resp.mark_changed(); }
    let v = *on;
    resp.widget_info(|| egui::WidgetInfo::selected(egui::Role::CheckBox, enabled, v, name));
    let s = sk(ui);
    let t = ui.ctx().animate_bool_with_time_and_easing(resp.id, v, if s.moving { 0.26 } else { 0.0 }, |t| if t <= 0.0 || t >= 1.0 { t } else { let u = 1.0 - t; 1.0 - u * u * u + (t * std::f32::consts::PI).sin() * 0.08 });
    let mut p = ui.painter().clone();
    if !enabled { p.set_opacity(p.opacity() * 0.45); }
    let off = if s.dark { rgba(255, 255, 255, 0.20) } else { rgba(70, 60, 120, 0.24) };
    p.add(RectShape::filled(r, cr(15.0), mix(off, rgb(43, 168, 79), t.clamp(0.0, 1.0))));
    let long = if resp.is_pointer_button_down_on() && s.moving { 5.0 } else { 0.0 };
    let w = 28.0 + long;
    let x = r.left() + 3.0 + (50.0 - 6.0 - w) * t;
    let knob = Rect::from_min_size(pos2(x, r.top() + 3.0), vec2(w, 24.0));
    p.add(shadow(knob, 12.0, 2.0, 6.0, rgba(0, 0, 0, 0.28)));
    p.add(RectShape::filled(knob, cr(12.0), Color32::WHITE));
    focus(&p, &resp, r, 15.0);
    resp.on_hover_cursor(CursorIcon::PointingHand)
}
/// Un titre, une explication, et l'interrupteur au bout. Toute la ligne se touche.
pub fn option(ui: &mut Ui, on: &mut bool, name: &str, sub: &str, enabled: bool) -> bool {
    row(ui, name, sub, 58.0, |ui| switch(ui, on, name, enabled).changed())
}
/// Une ligne de réglage : le texte à gauche, `add` à droite.
pub fn row<R>(ui: &mut Ui, name: &str, sub: &str, room: f32, add: impl FnOnce(&mut Ui) -> R) -> R {
    let s = sk(ui);
    ui.horizontal(|ui| {
        let w = (ui.available_width() - room - 10.0).max(60.0);
        ui.vertical(|ui| {
            ui.set_width(w);
            ui.spacing_mut().item_spacing.y = 1.0;
            ui.add_space(if sub.is_empty() { 6.0 } else { 0.0 });
            text(ui, name, strong(14.0), s.text);
            if !sub.is_empty() { hint(ui, sub); }
            ui.add_space(if sub.is_empty() { 6.0 } else { 0.0 });
        });
        right(ui, add)
    }).inner
}

/// Le choix entre plusieurs boutons collés ; la bulle de verre glisse.
pub fn seg(ui: &mut Ui, id: &str, all: &[(&str, &str)], now: &str, stretch: bool) -> Option<String> {
    let s = sk(ui);
    let h = 34.0;
    let ws: Vec<f32> = all.iter().map(|(_, l)| sized(ui.ctx(), l, fun(13.0)).x + 24.0).collect();
    let sum: f32 = ws.iter().sum::<f32>() + 6.0;
    let w = if stretch { ui.available_width() } else { sum.min(ui.available_width()) };
    let z = (w - 6.0) / (sum - 6.0);
    let (r, _) = ui.allocate_exact_size(vec2(w, h), Sense::hover());
    let p = ui.painter().with_clip_rect(ui.clip_rect());
    p.add(RectShape::filled(r, cr(17.0), s.cell2));
    let mut x = r.left() + 3.0;
    let mut out = None;
    let mut spots = vec![];
    for ((k, l), w) in all.iter().zip(&ws) {
        let c = Rect::from_min_size(pos2(x, r.top() + 3.0), vec2(w * z, h - 6.0));
        x += w * z;
        let resp = hit(ui, c, (id, k), l, *k == now);
        if resp.clicked() && *k != now { out = Some(k.to_string()); }
        spots.push((c, *l, *k == now, resp));
    }
    if let Some((c, ..)) = spots.iter().find(|x| x.2) {
        let t = if s.moving { 0.2 } else { 0.0 };
        let base = ui.scope_id().with((id, "bulle"));
        let l = ui.ctx().animate_value_with_time(base.with("x"), c.left() - r.left(), t) + r.left();
        let w = ui.ctx().animate_value_with_time(base.with("w"), c.width(), t);
        let b = Rect::from_min_size(pos2(l, c.top()), vec2(w, c.height()));
        p.extend(glass(ui.ctx(), b, 14.0, Glass::On));
    }
    for (c, l, on, resp) in spots {
        put_text(&p, c.shrink2(vec2(4.0, 0.0)), Align2::CENTER_CENTER, l, fun(13.0), if on || resp.hovered() { s.text } else { s.text2 });
        focus(&p, &resp, c, 14.0);
    }
    out
}

// ------------------------------------------------------------------ champs

pub struct Field<'a> { pub hint: &'a str, pub secret: bool, pub max: usize, pub on: bool, pub rows: usize, pub mono: bool, pub icon: Option<&'static str>, pub name: &'a str }
impl<'a> Default for Field<'a> { fn default() -> Self { Field { hint: "", secret: false, max: 300, on: true, rows: 1, mono: false, icon: None, name: "" } } }
pub fn field(ui: &mut Ui, id: impl std::hash::Hash + std::fmt::Debug, t: &mut String, f: Field) -> Response {
    let s = sk(ui);
    let at = ui.painter().add(Shape::Noop);
    let font = if f.mono { mono(12.5) } else { body(14.0) };
    let left = if f.icon.is_some() { 36 } else { 13 };
    let w = ui.available_width();
    let fid = ui.scope_id().with(id);
    let e = if f.rows > 1 { egui::TextEdit::multiline(t).desired_rows(f.rows) } else { egui::TextEdit::singleline(t) };
    let pad = if f.rows > 1 { 9 } else { ((36.0 - ui.fonts_mut(|x| x.row_height(&font))) / 2.0).max(0.0) as i8 };
    let out = e.id(fid).font(font).frame(egui::Frame::NONE.inner_margin(Margin { left, right: 13, top: pad, bottom: pad }))
        .hint_text(egui::RichText::new(super::lang::tr(f.hint).into_owned()).color(fade(s.muted, 0.82))).password(f.secret).char_limit(f.max).interactive(f.on)
        .desired_width(w).min_size(vec2(w, if f.rows > 1 { 0.0 } else { 36.0 })).show(ui);
    let resp = out.response.response;
    let name = if f.name.is_empty() { f.hint } else { f.name };
    let resp = if name.is_empty() { resp } else { resp.accessible_name(name) };
    let r = resp.rect;
    let k = if f.rows > 1 { 18.0 } else { 14.0 };
    let mut g: Vec<Shape> = vec![RectShape::filled(r, cr(k), s.field).into(), RectShape::stroke(r, cr(k), Stroke::new(1.0, s.line), StrokeKind::Inside).into()];
    if resp.has_focus() { g.push(RectShape::stroke(r, cr(k), Stroke::new(2.0, s.accent), StrokeKind::Inside).into()); }
    ui.painter().set(at, Shape::Vec(g));
    if let Some(d) = f.icon { icon(ui.painter(), d, Rect::from_center_size(pos2(r.left() + 20.0, r.center().y), Vec2::splat(16.0)), s.muted, 1.7); }
    resp
}
pub fn label(ui: &mut Ui, t: &str) -> Response { let c = sk(ui).text2; text(ui, t, body(13.0), c) }

/// Une liste à choix. Une recherche apparaît quand elle est longue.
pub fn select(ui: &mut Ui, id: impl std::hash::Hash + std::fmt::Debug, all: &[(String, String)], now: &str, empty: &str, name: &str, on: bool) -> Option<String> {
    let s = sk(ui);
    let shown = all.iter().find(|(k, _)| k == now).map(|(_, l)| l.as_str()).unwrap_or(empty);
    let w = ui.available_width();
    let pid = ui.scope_id().with(("choix", id));
    let (r, _) = ui.allocate_exact_size(vec2(w, 36.0), Sense::hover());
    let resp = ui.interact(r, pid, if on { Sense::click() } else { Sense::hover() });
    let said = if name.is_empty() { shown.to_string() } else { format!("{name} : {shown}") };
    resp.widget_info(|| egui::WidgetInfo::labeled(egui::Role::ComboBox, on, &said));
    let resp = if on { resp.on_hover_cursor(CursorIcon::PointingHand) } else { resp };
    let mut p = ui.painter().clone();
    if !on { p.set_opacity(p.opacity() * 0.5); }
    let h = warmth(ui, &resp);
    p.add(RectShape::filled(r, cr(14.0), mix(s.field, s.on, h * 0.6)));
    p.add(RectShape::stroke(r, cr(14.0), Stroke::new(1.0, s.line), StrokeKind::Inside));
    put_text(&p, Rect::from_min_max(pos2(r.left() + 13.0, r.top()), pos2(r.right() - 32.0, r.bottom())), Align2::LEFT_CENTER, shown, body(14.0), if all.iter().any(|(k, _)| k == now && !k.is_empty()) { s.text } else { s.text2 });
    icon(&p, ico::DOWN, Rect::from_center_size(pos2(r.right() - 18.0, r.center().y), Vec2::splat(14.0)), s.muted, 1.7);
    focus(&p, &resp, r, 14.0);
    pick_menu(ui, &resp, all, now, w)
}
fn pick_menu(ui: &Ui, resp: &Response, all: &[(String, String)], now: &str, w: f32) -> Option<String> {
    let mut out = None;
    let find = resp.id.with("cherche");
    if resp.clicked() { ui.ctx().data_mut(|d| d.insert_temp(find, (String::new(), true))); }
    popup(ui, resp, w.max(180.0), |ui| {
        let (mut q, first) = ui.ctx().data(|d| d.get_temp::<(String, bool)>(find)).unwrap_or_default();
        if all.len() > 9 {
            let f = field(ui, "cherche", &mut q, Field { hint: "Chercher", icon: Some(ico::SEARCH), max: 60, ..Default::default() });
            if first { f.request_focus(); }
        }
        ui.ctx().data_mut(|d| d.insert_temp(find, (q.clone(), false)));
        let q = super::fmt::plain(&q);
        let list: Vec<_> = all.iter().filter(|(_, l)| q.is_empty() || super::fmt::plain(l).contains(&q)).collect();
        if list.is_empty() { hint(ui, if all.is_empty() { "Rien à choisir ici." } else { "Rien trouvé." }); }
        egui::ScrollArea::vertical().max_height(300.0).show_rows(ui, 34.0, list.len(), |ui, rows| {
            ui.spacing_mut().item_spacing.y = 8.0;
            for (k, l) in &list[rows] { if menu_row(ui, l, None, k == now, true, false).clicked() { out = Some(k.clone()); } }
        });
    });
    if out.is_some() { egui::Popup::close_id(ui.ctx(), egui::Popup::default_response_id(resp)); }
    out.filter(|k| k != now)
}
/// Un menu de verre sous un bouton.
pub fn popup(ui: &Ui, resp: &Response, w: f32, add: impl FnOnce(&mut Ui)) {
    egui::Popup::from_toggle_button_response(resp).close_behavior(egui::PopupCloseBehavior::CloseOnClickOutside).frame(egui::Frame::NONE).gap(6.0).width(w)
        .show(|ui| { ui.set_width(w); float_box(ui, 20.0, 8.0, add); });
    let _ = ui;
}
pub fn float_box<R>(ui: &mut Ui, k: f32, pad: f32, add: impl FnOnce(&mut Ui) -> R) -> R { boxed(ui, Glass::Float, k, pad, add).inner }
pub fn menu_row(ui: &mut Ui, t: &str, ic: Option<&'static str>, on: bool, enabled: bool, danger: bool) -> Response {
    let s = sk(ui);
    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 34.0), if enabled { Sense::click() } else { Sense::hover() });
    resp.widget_info(|| egui::WidgetInfo::selected(egui::Role::Button, enabled, on, t));
    if resp.hovered() && enabled || resp.has_focus() { ui.painter().add(RectShape::filled(r, cr(13.0), s.on)); }
    let c = fade(if danger { s.bad } else { s.text }, if enabled { 1.0 } else { 0.45 });
    let mut l = r.left() + 11.0;
    if let Some(d) = ic { icon(ui.painter(), d, Rect::from_center_size(pos2(l + 8.0, r.center().y), Vec2::splat(16.0)), c, 1.6); l += 26.0; }
    put_text(ui.painter(), Rect::from_min_max(pos2(l, r.top()), pos2(r.right() - if on { 30.0 } else { 8.0 }, r.bottom())), Align2::LEFT_CENTER, t, body(14.0), c);
    if on { icon(ui.painter(), ico::CHECK, Rect::from_center_size(pos2(r.right() - 17.0, r.center().y), Vec2::splat(16.0)), s.accent, 1.9); }
    resp
}

pub fn slider(ui: &mut Ui, v: &mut i64, max: i64, step: i64, name: &str) -> Response {
    let s = sk(ui);
    let (r, mut resp) = ui.allocate_exact_size(vec2(ui.available_width(), 30.0), Sense::click_and_drag());
    let (a, z) = (r.left() + 17.0, r.right() - 17.0);
    let before = *v;
    if let Some(p) = resp.interact_pointer_pos() { *v = (((p.x - a) / (z - a)).clamp(0.0, 1.0) * max as f32 / step as f32).round() as i64 * step; }
    if resp.has_focus() { ui.input(|i| { if i.key_pressed(egui::Key::ArrowRight) { *v += step; } if i.key_pressed(egui::Key::ArrowLeft) { *v -= step; } }); *v = (*v).clamp(0, max); }
    if *v != before { resp.mark_changed(); }
    let x = *v as f64;
    resp.widget_info(|| egui::WidgetInfo::slider(true, x, name));
    let t = *v as f32 / max as f32;
    let c = a + (z - a) * t;
    let bar = |l: f32, r2: f32| Rect::from_min_max(pos2(l, r.center().y - 3.0), pos2(r2, r.center().y + 3.0));
    let p = ui.painter();
    p.add(RectShape::filled(bar(r.left(), r.right()), cr(3.0), if s.dark { rgba(255, 255, 255, 0.20) } else { rgba(70, 60, 120, 0.22) }));
    p.add(RectShape::filled(bar(r.left(), c), cr(3.0), s.accent));
    let big = ui.ctx().animate_bool_with_time(resp.id.with("g"), resp.dragged(), if s.moving { 0.14 } else { 0.0 });
    let k = Rect::from_center_size(pos2(c, r.center().y), vec2(34.0, 24.0) * (1.0 + 0.16 * big));
    p.add(shadow(k, 12.0, 2.0, 7.0, rgba(0, 0, 0, 0.32)));
    p.add(RectShape::filled(k, cr(k.height() / 2.0), Color32::WHITE));
    focus(p, &resp, k, 12.0);
    resp.on_hover_cursor(CursorIcon::PointingHand)
}

// ------------------------------------------------------------------ étiquettes

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Tone { Ok, Warn, Bad, Muted }
impl Tone { pub fn color(self, s: &Skin) -> Color32 { match self { Tone::Ok => s.ok, Tone::Warn => s.warn, Tone::Bad => s.bad, Tone::Muted => s.text2 } } }
pub fn pill_size(ctx: &egui::Context, t: &str, dot: bool) -> Vec2 { vec2(sized(ctx, t, strong(11.5)).x + if dot { 30.0 } else { 18.0 }, 22.0) }
pub fn pill_at(p: &Painter, r: Rect, t: &str, tone: Tone, dot: bool) {
    let s = skin(p.ctx());
    let c = tone.color(&s);
    p.add(RectShape::filled(r, cr(11.0), fade(c, if s.dark { 0.20 } else { 0.13 })));
    let mut l = r.left() + 9.0;
    if dot { p.circle_filled(pos2(l + 3.5, r.center().y), 3.5, c); l += 12.0; }
    put_text(p, Rect::from_min_max(pos2(l, r.top()), pos2(r.right() - 7.0, r.bottom())), Align2::LEFT_CENTER, t, strong(11.5), c);
}
pub fn pill(ui: &mut Ui, t: &str, tone: Tone, dot: bool) -> Response {
    let z = pill_size(ui.ctx(), t, dot);
    let (r, resp) = ui.allocate_exact_size(vec2(z.x.min(ui.available_width()), z.y), Sense::hover());
    resp.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Label, true, t));
    pill_at(ui.painter(), r, t, tone, dot);
    resp
}
pub fn empty(ui: &mut Ui, head: &str, sub: &str) {
    boxed(ui, Glass::Card, 24.0, 28.0, |ui| ui.vertical_centered(|ui| {
        let s = sk(ui);
        text(ui, head, title(16.0), s.text);
        if !sub.is_empty() { hint(ui, sub); }
    }));
}
pub fn meter(ui: &mut Ui, part: f32, c: Color32) {
    let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 6.0), Sense::hover());
    let s = sk(ui);
    ui.painter().add(RectShape::filled(r, cr(3.0), s.on));
    let w = (r.width() * part.clamp(0.0, 1.0)).max(6.0);
    ui.painter().add(RectShape::filled(Rect::from_min_size(r.min, vec2(w, 6.0)), cr(3.0), c));
}
pub fn spinner(ui: &mut Ui) {
    let (r, _) = ui.allocate_exact_size(Vec2::splat(30.0), Sense::hover());
    let s = sk(ui);
    let t = ui.input(|i| i.time) as f32;
    for k in 0..10 {
        let a = k as f32 / 10.0 * std::f32::consts::TAU + (t * 10.0).floor() / 10.0 * std::f32::consts::TAU;
        let d = vec2(a.cos(), a.sin());
        ui.painter().line_segment([r.center() + d * 6.0, r.center() + d * 12.0], Stroke::new(2.6, fade(s.text, 0.15 + 0.8 * k as f32 / 10.0)));
    }
    ui.ctx().request_repaint_after(std::time::Duration::from_millis(100));
}
pub fn loading(ui: &mut Ui) { boxed(ui, Glass::Card, 24.0, 28.0, |ui| ui.vertical_centered(spinner)); }

/// Colonnes de même largeur, moins nombreuses quand la place manque.
pub fn grid(ui: &mut Ui, n: usize, min: f32, max: usize, mut add: impl FnMut(&mut Ui, usize)) {
    let gap = 14.0;
    let w = ui.available_width();
    let per = (((w + gap) / (min + gap)).floor() as usize).clamp(1, max.min(n.max(1)));
    let cw = (w - gap * (per - 1) as f32) / per as f32;
    let mut i = 0;
    while i < n {
        let o = ui.cursor().min;
        let mut low = o.y;
        for c in 0..per.min(n - i) {
            let r = Rect::from_min_size(pos2(o.x + c as f32 * (cw + gap), o.y), vec2(cw, f32::INFINITY));
            let mut u = ui.new_child(egui::UiBuilder::new().max_rect(r).id_salt(("case", i + c)).layout(egui::Layout::top_down(Align::Min)));
            u.set_width(cw);
            add(&mut u, i + c);
            low = low.max(u.min_rect().bottom());
        }
        ui.allocate_rect(Rect::from_min_max(o, pos2(o.x + w, low)), Sense::hover());
        ui.add_space(gap - 8.0);
        i += per;
    }
}

// ------------------------------------------------------------------ images et robots

pub fn product_color(p: &str) -> Color32 {
    let h = match p {
        "Gestion" => 0x5865f2, "Shield" => 0x38bdf8, "Giveaway" => 0xf472b6, "Blacklist" => 0xef4444, "Voice Master" => 0x22c55e, "Sanction" => 0xf59e0b, "Musique" => 0xa855f7,
        "Everyone" => 0x14b8a6, "Dmall" => 0xec4899, "Boost" => 0xeab308, "Manager" => 0x818cf8, "Raid" => 0xf43f5e, "Gestion V4" => 0x7c6cff, "Coin" => 0xfbbf24, "Event" => 0xfb7185,
        "Musique V2" => 0xc084fc, "Ghost backup JS" => 0x94a3b8, "OAuth2 Restore" => 0x2dd4bf, "Tribunal" => 0xa8a29e, "Games" => 0x34d399, _ => 0x6d7cffu32,
    };
    rgb((h >> 16) as u8, (h >> 8) as u8, h as u8)
}
pub fn picture(p: &Painter, tex: TextureId, r: Rect, k: f32) { p.add(RectShape::filled(r, cr(radius(r, k)), Color32::WHITE).with_texture(tex, Rect::from_min_max(Pos2::ZERO, pos2(1.0, 1.0)))); }
/// Le petit robot dessiné quand un bot n'a pas de photo.
pub fn robot_face(p: &Painter, r: Rect, c: Color32, awake: bool) {
    let z = r.width() / 100.0;
    let at = |x: f32, y: f32| r.min + vec2(x, y) * z;
    let light = mix(c, Color32::WHITE, 0.55);
    p.line_segment([at(50.0, 26.0), at(50.0, 15.0)], Stroke::new(5.0 * z, light));
    p.circle_filled(at(50.0, 12.0), 6.0 * z, light);
    for x in [9.0, 82.0] { p.add(RectShape::filled(Rect::from_min_size(at(x, 46.0), vec2(9.0, 22.0) * z), cr(4.5 * z), light)); }
    p.add(RectShape::filled(Rect::from_min_max(at(18.0, 26.0), at(82.0, 84.0)), cr(20.0 * z), light));
    p.add(RectShape::filled(Rect::from_min_max(at(26.0, 36.0), at(74.0, 74.0)), cr(14.0 * z), rgb(30, 24, 66)));
    for x in [40.0, 60.0] {
        if awake { p.circle_filled(at(x, 52.0), 5.4 * z, rgb(150, 240, 255)); }
        else { p.line_segment([at(x - 5.0, 53.0), at(x + 5.0, 53.0)], Stroke::new(3.2 * z, rgb(140, 136, 180))); }
    }
    if awake { p.add(Shape::line((0..=8).map(|i| { let t = i as f32 / 8.0; at(42.0 + 16.0 * t, 62.0 + (t * std::f32::consts::PI).sin() * 5.0) }).collect(), PathStroke::new(3.0 * z, rgb(150, 240, 255)))); }
}

// ------------------------------------------------------------------ graphiques

pub fn ring(ui: &mut Ui, on: i64, total: i64) {
    let (r, resp) = ui.allocate_exact_size(Vec2::splat(120.0), Sense::hover());
    resp.widget_info(|| egui::WidgetInfo::labeled(egui::Role::ProgressIndicator, true, format!("{on} bots en ligne sur {total}")));
    let s = sk(ui);
    let part = if total > 0 { (on as f32 / total as f32).clamp(0.0, 1.0) } else { 0.0 };
    let part = ui.ctx().animate_value_with_time(resp.id.with("part"), part, if s.moving { 0.7 } else { 0.0 });
    let p = ui.painter();
    p.circle_stroke(r.center(), 51.0, Stroke::new(12.0, rgba(12, 6, 60, 0.42)));
    if part > 0.0 {
        let n = (part * 90.0).ceil().max(2.0) as usize;
        let at = |t: f32| { let a = (t * part * 360.0 - 90.0).to_radians(); r.center() + vec2(a.cos(), a.sin()) * 51.0 };
        let c = rgb(120, 255, 170);
        p.add(Shape::line((0..=n).map(|i| at(i as f32 / n as f32)).collect(), PathStroke::new(12.0, c)));
        for t in [0.0, 1.0] { p.circle_filled(at(t), 6.0, c); }
    }
    p.text(r.center() - vec2(0.0, 7.0), Align2::CENTER_CENTER, on.to_string(), title(34.0), Color32::WHITE);
    p.text(r.center() + vec2(0.0, 18.0), Align2::CENTER_CENTER, super::lang::tr(&format!("sur {total}")).into_owned(), strong(12.5), rgba(255, 255, 255, 0.92));
}
pub fn spark(p: &Painter, r: Rect, v: &[f64], c: Color32) {
    if v.len() < 2 { return; }
    let max = v.iter().cloned().fold(0.0, f64::max) * 1.15;
    let max = if max <= 0.0 { 1.0 } else { max };
    let at = |i: usize| pos2(r.left() + r.width() * i as f32 / (v.len() - 1) as f32, r.bottom() - (v[i] / max) as f32 * r.height());
    area(p, (0..v.len()).map(at).collect(), r.bottom(), c);
}
fn area(p: &Painter, pts: Vec<Pos2>, base: f32, c: Color32) {
    let mut m = egui::Mesh::default();
    for q in &pts { m.colored_vertex(*q, fade(c, 0.28)); m.colored_vertex(pos2(q.x, base), fade(c, 0.02)); }
    for i in 0..pts.len().saturating_sub(1) as u32 { m.add_triangle(i * 2, i * 2 + 1, i * 2 + 2); m.add_triangle(i * 2 + 1, i * 2 + 2, i * 2 + 3); }
    p.add(m);
    p.add(Shape::line(pts, PathStroke::new(2.0, c)));
}
/// Des graduations rondes : 1, 2, 2,5 ou 5 fois une puissance de dix.
pub fn steps(max: f64, whole: bool) -> f64 {
    let max = max.max(if whole { 4.0 } else { 0.0001 });
    let mag = 10f64.powf((max / 4.0).log10().floor());
    let st = [1.0, 2.0, 2.5, 5.0, 10.0].iter().map(|k| k * mag).find(|s| s * 4.0 >= max - 1e-9).unwrap_or(max / 4.0);
    if whole { st.ceil().max(1.0) } else { st }
}
fn frame(ui: &mut Ui, h: f32, step: f64, name: &str) -> (Rect, Rect, Response, Painter) {
    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), h), Sense::hover());
    resp.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Image, true, name));
    let s = sk(ui);
    let g = Rect::from_min_max(r.min + vec2(46.0, 8.0), r.max - vec2(8.0, 24.0));
    let p = ui.painter().clone();
    for i in 0..=4 {
        let y = g.bottom() - g.height() * i as f32 / 4.0;
        p.hline(g.x_range(), y, Stroke::new(1.0, if i == 0 { fade(s.text, 0.30) } else { s.line }));
        p.text(pos2(g.left() - 8.0, y), Align2::RIGHT_CENTER, super::fmt::dec(step * i as f64, 2), body(11.5), s.muted);
    }
    (r, g, resp, p)
}
fn tip(p: &Painter, r: Rect, at: Pos2, t: &str) {
    let z = sized(p.ctx(), t, strong(12.5)) + vec2(22.0, 14.0);
    let x = (at.x - z.x / 2.0).clamp(r.left(), (r.right() - z.x).max(r.left()));
    let b = Rect::from_min_size(pos2(x, (at.y - z.y - 12.0).max(r.top())), z);
    let p = p.clone().with_layer_id(egui::LayerId::new(egui::Order::Tooltip, Id::unique("bulle")));
    p.extend(glass(p.ctx(), b, 12.0, Glass::Float));
    put_text(&p, b, Align2::CENTER_CENTER, t, strong(12.5), skin(p.ctx()).text);
}
/// Une mesure dans le temps. Au moins `floor` en haut de l'échelle, pour ne pas grossir un détail.
pub fn line_chart(ui: &mut Ui, name: &str, pts: &[(i64, f64)], unit: &str, floor: f64) {
    card(ui, name, |ui| {
        if pts.len() < 2 { hint(ui, "Les mesures arrivent dans quelques secondes."); return; }
        let st = steps(pts.iter().map(|p| p.1).fold(floor, f64::max), false);
        let last = pts[pts.len() - 1];
        let (r, g, resp, p) = frame(ui, 180.0, st, &format!("{name}, dernière mesure {} {unit}", super::fmt::dec(last.1, 1)));
        let s = sk(ui);
        let (t0, t1) = (pts[0].0, last.0.max(pts[0].0 + 1));
        let at = |q: &(i64, f64)| pos2(g.left() + g.width() * (q.0 - t0) as f32 / (t1 - t0) as f32, g.bottom() - g.height() * (q.1 / (st * 4.0)) as f32);
        area(&p, pts.iter().map(at).collect(), g.bottom(), s.accent);
        p.text(pos2(g.left(), r.bottom()), Align2::LEFT_BOTTOM, super::fmt::minute(t0), body(11.5), s.muted);
        p.text(pos2(g.right(), r.bottom()), Align2::RIGHT_BOTTOM, super::fmt::minute(t1), body(11.5), s.muted);
        if let Some(m) = resp.hover_pos() {
            if let Some(q) = pts.iter().min_by(|a, b| (at(a).x - m.x).abs().total_cmp(&(at(b).x - m.x).abs())) {
                let c = at(q);
                p.vline(c.x, g.y_range(), Stroke::new(1.0, fade(s.text, 0.35)));
                p.circle(c, 4.5, s.accent, Stroke::new(2.0, Color32::WHITE));
                tip(&p, r, c, &format!("{} : {} {unit}", super::fmt::hour(q.0), super::fmt::dec(q.1, 1)));
            }
        }
    });
}
pub struct Bar { pub label: String, pub values: Vec<f64>, pub tip: String }
pub fn bars(ui: &mut Ui, name: &str, list: &[Bar], colors: &[Color32], whole: bool) {
    let max = list.iter().flat_map(|b| &b.values).cloned().fold(0.0, f64::max);
    let st = steps(max.max(1.0), whole);
    let (r, g, resp, p) = frame(ui, 220.0, st, name);
    let s = sk(ui);
    let gw = g.width() / list.len().max(1) as f32;
    let k = colors.len() as f32;
    let bw = ((gw * 0.62 - 2.0 * (k - 1.0)) / k).clamp(2.0, 22.0);
    let every = list.len().div_ceil(((g.width() / 52.0) as usize).max(1));
    let over = resp.hover_pos().filter(|m| m.x >= g.left()).map(|m| ((m.x - g.left()) / gw) as usize).filter(|i| *i < list.len());
    for (i, b) in list.iter().enumerate() {
        let c = g.left() + gw * (i as f32 + 0.5);
        if over == Some(i) { p.add(RectShape::filled(Rect::from_center_size(pos2(c, g.center().y), vec2(gw, g.height())), cr(6.0), s.cell2)); }
        let mut x = c - (bw * k + 2.0 * (k - 1.0)) / 2.0;
        for (v, col) in b.values.iter().zip(colors) {
            if *v > 0.0 {
                let h = (g.height() * (*v / (st * 4.0)) as f32).max(3.0);
                let q = (bw / 2.0).min(5.0).min(h) as u8;
                p.add(RectShape::filled(Rect::from_min_max(pos2(x, g.bottom() - h), pos2(x + bw, g.bottom())), CornerRadius { nw: q, ne: q, sw: 0, se: 0 }, *col));
            }
            x += bw + 2.0;
        }
        if (list.len() - 1 - i) % every == 0 { p.text(pos2(c, r.bottom()), Align2::CENTER_BOTTOM, &b.label, body(11.5), s.muted); }
    }
    if let Some(i) = over { tip(&p, r, pos2(g.left() + gw * (i as f32 + 0.5), g.top() + 34.0), &list[i].tip); }
}
/// Un tableau simple : la première colonne à gauche, les nombres à droite.
pub fn table(ui: &mut Ui, id: &str, heads: &[&str], rows: &[Vec<String>]) {
    let s = sk(ui);
    egui::ScrollArea::vertical().id_salt(id).max_height(320.0).auto_shrink([false, true]).show(ui, |ui| {
        ui.spacing_mut().item_spacing.y = 0.0;
        let w = ui.available_width() - 10.0;
        let cw = w / heads.len() as f32;
        for (k, row) in std::iter::once(heads.iter().map(|h| h.to_string()).collect::<Vec<_>>()).chain(rows.iter().cloned()).enumerate() {
            let (r, _) = ui.allocate_exact_size(vec2(w, 30.0), Sense::hover());
            if k > 0 { ui.painter().hline(r.x_range(), r.top(), Stroke::new(1.0, s.line)); }
            for (c, t) in row.iter().enumerate() {
                let q = Rect::from_min_size(pos2(r.left() + cw * c as f32, r.top()), vec2(cw - 8.0, 30.0));
                put_text(ui.painter(), q, if c == 0 { Align2::LEFT_CENTER } else { Align2::RIGHT_CENTER }, t, if k == 0 { strong(12.5) } else { body(13.0) }, if k == 0 { s.text2 } else { s.text });
            }
        }
    });
}
/// Un bloc qui s'ouvre et se ferme.
pub fn fold(ui: &mut Ui, id: &str, name: &str, add: impl FnOnce(&mut Ui)) {
    let s = sk(ui);
    let key = ui.scope_id().with(("pli", id));
    let mut open = ui.ctx().data(|d| d.get_temp::<bool>(key)).unwrap_or(false);
    let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 32.0), Sense::hover());
    let resp = ui.interact(r, key, Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
    resp.widget_info(|| egui::WidgetInfo::selected(egui::Role::Button, true, open, name));
    if resp.clicked() { open = !open; ui.ctx().data_mut(|d| d.insert_temp(key, open)); }
    icon(ui.painter(), if open { ico::DOWN } else { ico::RIGHT }, Rect::from_center_size(pos2(r.left() + 9.0, r.center().y), Vec2::splat(15.0)), s.accent, 1.9);
    put_text(ui.painter(), Rect::from_min_max(pos2(r.left() + 24.0, r.top()), r.max), Align2::LEFT_CENTER, name, strong(13.5), if resp.hovered() { s.text } else { s.accent });
    focus(ui.painter(), &resp, r, 10.0);
    if open { add(ui); }
}
/// Du texte technique, qu'on peut sélectionner et copier.
pub fn code(ui: &mut Ui, id: &str, t: &str, high: f32, bottom: bool) {
    boxed(ui, Glass::Inner, 16.0, 12.0, |ui| {
        egui::ScrollArea::both().id_salt(id).max_height(high).auto_shrink([false, true]).stick_to_bottom(bottom).show(ui, |ui| {
            let c = sk(ui).text2;
            ui.add(egui::Label::new(egui::RichText::new(t).font(mono(12.5)).color(c)).selectable(true).extend());
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_icon_stays_in_its_square() {
        for d in [ico::HOME, ico::BOT, ico::SERVER, ico::LIVE, ico::PULSE, ico::ERROR, ico::CLOCK, ico::BLOCK, ico::FOLDER, ico::FILE, ico::PICTURE, ico::SALES, ico::CUBE, ico::STAR, ico::SLIDERS, ico::USER, ico::PLAY, ico::STOP, ico::TURN, ico::SEARCH, ico::CLOSE, ico::DOWN, ico::RIGHT, ico::CHECK, ico::PEN, ico::COPY, ico::SAVE, ico::TRASH, ico::PLUS, ico::EYE] {
            let l = path(d);
            assert!(!l.is_empty(), "{d}");
            for (pts, _) in l.iter() { assert!(pts.len() > 1 && pts.iter().all(|p| (0.0..=24.0).contains(&p.x) && (0.0..=24.0).contains(&p.y)), "{d} {pts:?}"); }
        }
    }
    #[test]
    fn round_scales() {
        assert_eq!(steps(10.0, true), 3.0);
        assert_eq!(steps(100.0, false), 25.0);
        assert_eq!(steps(0.0, true), 1.0);
        assert!(steps(76.0, false) * 4.0 >= 76.0);
    }
    /// Lisible partout : 4,5 pour 1 au moins, sur chaque sorte de volet.
    #[test]
    fn contrast() {
        let lum = |c: Color32| { let f = |x: u8| { let x = x as f32 / 255.0; if x <= 0.03928 { x / 12.92 } else { ((x + 0.055) / 1.055).powf(2.4) } }; 0.2126 * f(c.r()) + 0.7152 * f(c.g()) + 0.0722 * f(c.b()) };
        let ratio = |a: Color32, b: Color32| { let (a, b) = (lum(a), lum(b)); (a.max(b) + 0.05) / (a.min(b) + 0.05) };
        for dark in [true, false] {
            let s = Skin::new(dark, false, TextureId::default());
            let over = |c: Color32, b: Color32| { let t = 1.0 - c.a() as f32 / 255.0; let f = |c: u8, b: u8| (c as f32 + b as f32 * t).round() as u8; rgb(f(c.r(), b.r()), f(c.g(), b.g()), f(c.b(), b.b())) };
            // Le verre au-dessus des pires bannières : blanche, noire, et chaque couleur vive.
            for under in [[255.0; 3], [0.0; 3], [128.0; 3], [255.0, 0.0, 0.0], [0.0, 255.0, 0.0], [0.0, 0.0, 255.0], [255.0, 255.0, 0.0], [0.0, 255.0, 255.0], [255.0, 0.0, 255.0]] {
              let g = soft::tint(under, s.dark).map(|x| x.round() as u8);
              let g = rgb(g[0], g[1], g[2]);
              for (on, bg) in [("verre", g), ("bloc", over(s.cell2, g)), ("champ", over(s.field, g)), ("champ dans un bloc", over(s.field, over(s.cell2, g)))] {
                for (what, c) in [("texte", s.text), ("texte2", s.text2), ("discret", s.muted), ("accent", s.accent), ("ok", s.ok), ("attention", s.warn), ("erreur", s.bad)] {
                    assert!(ratio(c, bg) >= 4.5, "{what} sur {on}, dessous {under:?}, sombre={dark} : {:.2}", ratio(c, bg));
                }
              }
            }
        }
    }
}
