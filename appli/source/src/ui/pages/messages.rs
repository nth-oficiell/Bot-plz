//! Créateur de messages : on écrit, l'aperçu façon Discord se met à jour, puis le bot l'envoie dans un salon.
use super::*;

fn hex(t: &str) -> Option<Color32> {
    let t = t.trim().trim_start_matches('#');
    if t.len() != 6 { return None; }
    let v = u32::from_str_radix(t, 16).ok()?;
    Some(rgb((v >> 16) as u8, (v >> 8) as u8, v as u8))
}

/// « 31/12 20:30 » ou « 31/12/2027 20:30 », à l'heure du PC, en millisecondes. Une date passée sans année va à l'an prochain.
fn when(t: &str) -> Option<i64> {
    use chrono::{Datelike, Local, NaiveDate, TimeZone};
    let (d, h) = t.trim().split_once(' ')?;
    let p: Vec<&str> = d.split('/').collect();
    let (hh, mm) = h.trim().split_once(':')?;
    let (day, mon) = (p.first()?.parse().ok()?, p.get(1)?.parse().ok()?);
    let now = Local::now();
    let mut y = p.get(2).and_then(|y| y.parse::<i32>().ok()).unwrap_or(now.year());
    let at = |y| NaiveDate::from_ymd_opt(y, mon, day)?.and_hms_opt(hh.parse().ok()?, mm.parse().ok()?, 0).and_then(|n| Local.from_local_datetime(&n).earliest());
    let mut v = at(y)?;
    if p.len() < 3 && v < now { y += 1; v = at(y)?; }
    Some(v.timestamp_millis())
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
            let mut plain = self.form.get("mk-plain").is_some_and(|v| v == "1");
            ui.horizontal(|ui| {
                if switch(ui, &mut plain, "Message classique", true).changed() { self.form.insert("mk-plain", if plain { "1" } else { "" }.into()); }
                text(ui, "Message classique, sans container (image en pièce jointe)", body(13.5), sk(ui).text);
            });
            label(ui, "Programmer l’envoi (facultatif)");
            field(ui, "mk-at", self.form.entry("mk-at").or_default(), Field { hint: "31/12 20:30", name: "Date d’envoi", max: 16, ..Default::default() });
            let at = self.form.get("mk-at").cloned().unwrap_or_default();
            if !at.trim().is_empty() && when(&at).is_none() { hint(ui, "Écris la date comme ceci : 31/12 20:30"); }
        });
        self.mk_extras(ui);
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
            if get(self, "mk-plain") != "1" { ui.painter().rect_filled(Rect::from_min_size(r.min, vec2(4.0, r.height())), 4.0, bar); }
            ui.add_space(6.0);
            let ready = !bot.is_empty() && !guild.is_empty() && !chan.is_empty();
            if !ready { hint(ui, "Choisis le bot, le serveur et le salon pour pouvoir envoyer."); }
            let at = when(&get(self, "mk-at"));
            if btn(if at.is_some() { "Programmer" } else { "Envoyer" }).primary().enabled(ready && !self.is_busy("mk")).show(ui).clicked() {
                let mut body = json!({ "guild": guild, "channel": chan, "title": title, "text": body_t, "color": color, "image": image, "label": blabel, "link": get(self, "mk-link"), "plain": get(self, "mk-plain") == "1" });
                if let Some(t) = at { body["at"] = json!(t); }
                self.post("mk", format!("/api/bots/{bot}/send"), body, |a, _| { a.mkx = nil(); });
            }
        });
    }
    /// Les modèles enregistrés et les envois programmés.
    fn mk_extras(&mut self, ui: &mut Ui) {
        if self.mkx.is_null() {
            self.mkx = Rc::new(json!({ "wait": true }));
            self.load("mk-x", "/api/messages", |a, d| a.mkx = Rc::new(d));
        }
        let x = self.mkx.clone();
        let keys = [("title", "mk-title"), ("text", "mk-text"), ("color", "mk-color"), ("image", "mk-image"), ("label", "mk-label"), ("link", "mk-link")];
        card(ui, "Modèles", |ui| {
            let tpl = list(&x["templates"]);
            if tpl.is_empty() { hint(ui, "Aucun modèle. Écris un message, donne-lui un nom et enregistre-le pour le réutiliser."); }
            for t in tpl.iter() {
                let name = s(&t["name"]);
                ui.horizontal(|ui| {
                    text(ui, &name, strong(14.0), sk(ui).text);
                    if btn("Utiliser").small().name(format!("Utiliser le modèle {name}")).show(ui).clicked() {
                        for (k, f) in keys { self.form.insert(f, s(&t["msg"][k])); }
                        if let Some(c) = self.form.get_mut("mk-color") { if !c.is_empty() && !c.starts_with('#') { c.insert(0, '#'); } }
                        self.form.insert("mk-plain", if t["msg"]["plain"].as_bool() == Some(true) { "1" } else { "" }.into());
                    }
                    if btn("Supprimer").small().name(format!("Supprimer le modèle {name}")).show(ui).clicked() {
                        self.post("mk-tpl", "/api/messages", json!({ "action": "delete", "name": name }), |a, _| a.mkx = nil());
                    }
                });
            }
            ui.horizontal(|ui| {
                let z = btn("Enregistrer").small().size(ui.ctx()).x;
                ui.scope(|ui| { ui.set_max_width(ui.available_width() - z - 8.0); field(ui, "mk-tname", self.form.entry("mk-tname").or_default(), Field { hint: "Nom du modèle", name: "Nom du modèle", max: 60, ..Default::default() }) });
                if btn("Enregistrer").small().name("Enregistrer le modèle").show(ui).clicked() {
                    let g = |k: &str| self.form.get(k).cloned().unwrap_or_default();
                    let body = json!({ "action": "save", "name": g("mk-tname"), "title": g("mk-title"), "text": g("mk-text"), "color": g("mk-color"), "image": g("mk-image"), "label": g("mk-label"), "link": g("mk-link"), "plain": g("mk-plain") == "1" });
                    self.post("mk-tpl", "/api/messages", body, |a, _| a.mkx = nil());
                }
            });
        });
        let queue = list(&x["queue"]);
        if queue.is_empty() { return; }
        card(ui, "Messages programmés", |ui| for q in queue.iter() {
            let id = s(&q["id"]);
            let at = chrono::DateTime::from_timestamp_millis(i(&q["at"])).map(|d| d.with_timezone(&chrono::Local).format("%d/%m %H:%M").to_string()).unwrap_or_default();
            ui.horizontal(|ui| {
                text(ui, &format!("{at}, #{} : {}", s(&q["channelName"]), s(&q["title"])), body(13.5), sk(ui).text);
                if btn("Annuler").small().name(format!("Annuler l’envoi du {at}")).show(ui).clicked() {
                    self.post("mk-q", "/api/messages", json!({ "action": "cancel", "id": id }), |a, _| a.mkx = nil());
                }
            });
        });
    }
}
