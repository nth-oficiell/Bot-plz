//! Créateur de messages : on écrit, l'aperçu façon Discord se met à jour, puis le bot l'envoie dans un salon.
use super::*;

fn hex(t: &str) -> Option<Color32> {
    let t = t.trim().trim_start_matches('#');
    if t.len() != 6 { return None; }
    let v = u32::from_str_radix(t, 16).ok()?;
    Some(rgb((v >> 16) as u8, (v >> 8) as u8, v as u8))
}

impl App {
    pub(super) fn page_messages(&mut self, ui: &mut Ui) {
        let bots: Vec<(String, String)> = self.bots.iter().filter(|b| s(&b["state"]) == "online").map(|b| (s(&b["id"]), name_of(b))).collect();
        let get = |a: &App, k: &str| a.form.get(k).cloned().unwrap_or_default();
        let (bot, guild, chan) = (get(self, "mk-bot"), get(self, "mk-guild"), get(self, "mk-channel"));
        let guilds: Vec<(String, String)> = list(&self.mk["guilds"]).iter().map(|g| (s(&g["id"]), s(&g["name"]))).collect();
        let chans: Vec<(String, String)> = list(&self.mk["channels"]).iter().map(|c| (s(&c["id"]), format!("#{}", s(&c["name"])))).collect();
        card(ui, "Où l’envoyer", |ui| {
            if bots.is_empty() { hint(ui, "Aucun bot en ligne. Démarre un bot pour envoyer un message."); }
            if let Some(v) = select(ui, "mk-bot", &bots, &bot, "Choisis un bot en ligne", "Bot", !bots.is_empty()) {
                self.form.insert("mk-bot", v.clone()); self.form.remove("mk-guild"); self.form.remove("mk-channel");
                self.mk = Rc::new(json!({}));
                self.load("mk-g", format!("/api/bots/{v}"), |a, d| a.mk = Rc::new(json!({ "guilds": d["servers"].clone() })));
            }
            if let Some(v) = select(ui, "mk-guild", &guilds, &guild, "Choisis un serveur", "Serveur", !guilds.is_empty()) {
                self.form.insert("mk-guild", v.clone()); self.form.remove("mk-channel");
                let b2 = bot.clone();
                self.load("mk-c", format!("/api/bots/{b2}/channels?guild={v}"), |a, d| { let g = a.mk["guilds"].clone(); a.mk = Rc::new(json!({ "guilds": g, "channels": d["channels"].clone() })); });
            }
            if let Some(v) = select(ui, "mk-channel", &chans, &chan, "Choisis un salon", "Salon", !chans.is_empty()) { self.form.insert("mk-channel", v); }
        });
        card(ui, "Le message", |ui| {
            label(ui, "Titre");
            field(ui, "mk-title", self.form.entry("mk-title").or_default(), Field { hint: "Titre (facultatif)", name: "Titre", max: 200, ..Default::default() });
            label(ui, "Texte");
            field(ui, "mk-text", self.form.entry("mk-text").or_default(), Field { hint: "**gras**, *italique*, -# petit texte", name: "Texte", max: 3800, rows: 6, ..Default::default() });
            label(ui, "Couleur (code hexadécimal)");
            field(ui, "mk-color", self.form.entry("mk-color").or_insert_with(|| "#5865F2".into()), Field { hint: "#5865F2", name: "Couleur", max: 7, mono: true, ..Default::default() });
            label(ui, "Image (lien https, facultatif)");
            field(ui, "mk-image", self.form.entry("mk-image").or_default(), Field { hint: "https://…", name: "Image", max: 500, ..Default::default() });
            label(ui, "Bouton lien (facultatif)");
            field(ui, "mk-label", self.form.entry("mk-label").or_default(), Field { hint: "Texte du bouton", name: "Texte du bouton", max: 80, ..Default::default() });
            field(ui, "mk-link", self.form.entry("mk-link").or_default(), Field { hint: "https://…", name: "Lien du bouton", max: 500, ..Default::default() });
        });
        let (title, body_t, color, image, blabel) = (get(self, "mk-title"), get(self, "mk-text"), get(self, "mk-color"), get(self, "mk-image"), get(self, "mk-label"));
        card(ui, "Aperçu", |ui| {
            if title.trim().is_empty() && body_t.trim().is_empty() && image.trim().is_empty() { hint(ui, "L’aperçu apparaît ici dès que tu écris."); return; }
            let bar = hex(&color).unwrap_or(rgb(88, 101, 242));
            let inner = egui::Frame::new().fill(rgb(43, 45, 49)).corner_radius(8.0).inner_margin(egui::Margin { left: 16, right: 14, top: 12, bottom: 12 }).show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.spacing_mut().item_spacing.y = 8.0;
                if !title.trim().is_empty() { text(ui, title.trim(), strong(17.0), rgb(255, 255, 255)); }
                if !title.trim().is_empty() && (!body_t.trim().is_empty() || !image.trim().is_empty()) { ui.separator(); }
                for line in body_t.lines() {
                    let small = line.starts_with("-# ");
                    let l = line.trim_start_matches("-# ").replace("**", "").replace('*', "");
                    text(ui, if l.is_empty() { " " } else { &l }, if small { body(12.0) } else { body(14.0) }, if small { rgb(148, 155, 164) } else { rgb(219, 222, 225) });
                }
                if !image.trim().is_empty() { text(ui, &format!("Image : {}", image.trim()), body(12.0), rgb(148, 155, 164)); }
                if !blabel.trim().is_empty() { row_box(ui, |ui| { text(ui, blabel.trim(), strong(13.0), rgb(255, 255, 255)); }); }
            });
            let r = inner.response.rect;
            ui.painter().rect_filled(Rect::from_min_size(r.min, vec2(4.0, r.height())), 4.0, bar);
            ui.add_space(6.0);
            let ready = !bot.is_empty() && !guild.is_empty() && !chan.is_empty();
            if !ready { hint(ui, "Choisis le bot, le serveur et le salon pour pouvoir envoyer."); }
            if btn("Envoyer").primary().enabled(ready && !self.is_busy("mk")).show(ui).clicked() {
                let body = json!({ "guild": guild, "channel": chan, "title": title, "text": body_t, "color": color, "image": image, "label": blabel, "link": get(self, "mk-link") });
                self.post("mk", format!("/api/bots/{bot}/send"), body, |_, _| {});
            }
        });
    }
}
