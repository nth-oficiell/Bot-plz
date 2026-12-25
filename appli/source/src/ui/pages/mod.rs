//! Les pages, une par fichier. Chacune lit les réponses du manager et dessine.
mod app;
mod bot;
pub(super) mod files;
mod home;
mod lists;
mod manager;
mod sales;
mod watch;
mod team;
mod messages;

use super::{fmt::*, kit::*, *};
use egui::{pos2, vec2, Align2, Color32, Rect, Sense, Ui, Vec2};

/// Une carte de chiffre.
pub fn stat(ui: &mut Ui, name: &str, value: &str, sub: &str, part: Option<f64>, tone: Option<Tone>) {
    boxed(ui, Glass::Card, 24.0, 18.0, |ui| {
        let k = sk(ui);
        ui.spacing_mut().item_spacing.y = 3.0;
        text(ui, name, strong(13.0), k.text2);
        line(ui, value, title(24.0), tone.map(|t| t.color(&k)).unwrap_or(k.text));
        if let Some(p) = part { ui.add_space(3.0); meter(ui, p as f32, if p > 0.9 { k.bad } else if p > 0.75 { k.warn } else { k.accent }); ui.add_space(3.0); }
        if !sub.is_empty() { text(ui, sub, body(12.5), k.muted); }
    });
}

impl App {
    /// La photo d'un bot, ou le petit robot. Le tour a la couleur du bot ; il est grisé quand il dort.
    pub(super) fn badge(&mut self, p: &egui::Painter, r: Rect, product: &str, avatar: &str, up: bool) {
        let c = product_color(product);
        let k = r.width() * 0.32;
        p.add(egui::epaint::RectShape::filled(r, k as u8, mix(c, rgb(16, 12, 44), 0.72)));
        let mut p = p.clone();
        if !up { p.set_opacity(p.opacity() * 0.55); }
        match self.img(avatar, 128) { Some((t, _)) => picture(&p, t, r, k), None => robot_face(&p, r.shrink(r.width() * 0.13), c, up) }
        p.add(egui::epaint::RectShape::stroke(r, k as u8, egui::Stroke::new((r.width() * 0.045).clamp(1.2, 2.4), c), egui::StrokeKind::Inside));
    }
    /// Le même, d'après l'identifiant : la photo vient de la liste des bots.
    pub(super) fn badge_of(&mut self, ui: &mut Ui, z: f32, id: i64, product: &str, avatar: &Value) {
        let (r, _) = ui.allocate_exact_size(Vec2::splat(z), Sense::hover());
        let known = self.bots.clone();
        let b = known.iter().find(|b| i(&b["id"]) == id);
        let photo = first(&[avatar, b.map(|b| &b["avatar"]).unwrap_or(&Value::Null)]);
        let (photo, product) = if id == 0 { (s(&self.state["brandAvatar"]), "Manager") } else { (photo, product) };
        self.badge(ui.painter(), r, product, &photo, id == 0 || b.is_none_or(awake));
    }
    pub(super) fn face(&mut self, p: &egui::Painter, r: Rect, url: &str, name: &str) {
        if let Some((t, _)) = self.img(url, 128) { return picture(p, t, r, r.width()); }
        p.circle_filled(r.center(), r.width() / 2.0, rgb(124, 92, 236));
        p.text(r.center(), Align2::CENTER_CENTER, name.chars().next().unwrap_or('?').to_uppercase().to_string(), title(r.width() * 0.46), Color32::WHITE);
    }
    pub(super) fn server_icon(&mut self, ui: &mut Ui, z: f32, x: &Value) {
        let (r, _) = ui.allocate_exact_size(Vec2::splat(z), Sense::hover());
        let k = sk(ui);
        if let Some((t, _)) = self.img(&s(&x["icon"]), 128) { return picture(ui.painter(), t, r, z * 0.32); }
        ui.painter().rect_filled(r, z * 0.32, k.on);
        ui.painter().text(r.center(), Align2::CENTER_CENTER, s(&x["name"]).chars().next().unwrap_or('?').to_uppercase().to_string(), title(z * 0.42), k.text);
    }
    /// Une ligne de liste : une image, un titre et un sous-titre qui prennent la place, puis la fin à droite.
    pub(super) fn list_row(&mut self, ui: &mut Ui, pic: impl FnOnce(&mut App, &mut Ui), head: &str, sub: &str, room: f32, end: impl FnOnce(&mut App, &mut Ui)) {
        row_box(ui, |ui| ui.horizontal(|ui| {
            pic(self, ui);
            let k = sk(ui);
            let w = (ui.available_width() - room - if room > 0.0 { 8.0 } else { 0.0 }).max(80.0);
            ui.vertical(|ui| {
                ui.set_width(w);
                ui.spacing_mut().item_spacing.y = 1.0;
                text(ui, head, strong(14.0), k.text);
                if !sub.is_empty() { text(ui, sub, body(12.5), k.muted); }
            });
            if room > 0.0 { right(ui, |ui| end(self, ui)); }
        }));
    }
    /// Un grand nombre à droite, avec sa légende.
    pub(super) fn side(ui: &mut Ui, big: &str, small: &str) {
        let k = sk(ui);
        ui.with_layout(egui::Layout::top_down(egui::Align::Max), |ui| { ui.spacing_mut().item_spacing.y = 0.0; line(ui, big, strong(14.0), k.text); line(ui, small, body(12.0), k.muted); });
    }

    pub(super) fn draw_page(&mut self, ui: &mut Ui) {
        match self.route.view.as_str() {
            "overview" => self.page_home(ui),
            "bots" => self.page_pick(ui),
            "bot" => self.page_bot(ui),
            "servers" => self.page_servers(ui),
            "live" => self.page_live(ui),
            "monitor" => self.page_monitor(ui),
            "errors" => self.page_errors(ui),
            "audit" => self.page_audit(ui),
            "sales" => self.page_sales(ui),
            "manager" => self.page_manager(ui),
            "blacklist" => self.page_blacklist(ui),
            "tickets" => self.page_tickets(ui),
            "messages" => self.page_messages(ui),
            "files" => self.page_files(ui),
            "account" => self.page_account(ui),
            _ => self.page_app(ui),
        }
    }
}
fn at(r: Rect, x: f32, y: f32, w: f32, h: f32) -> Rect { Rect::from_min_size(r.min + vec2(x, y), vec2(w, h)) }
fn corner(r: Rect, z: Vec2) -> Rect { Rect::from_min_size(pos2(r.right() - z.x, r.center().y - z.y / 2.0), z) }
