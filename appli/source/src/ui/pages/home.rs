//! L'accueil.
use super::*;

fn hello(on: i64, total: i64) -> String {
    if total == 0 { return "Pas encore de bot ici. Passe sur le Discord pour choisir le premier !".into(); }
    if on == total { return if total > 1 { format!("Tes {total} bots sont réveillés et au travail.") } else { "Ton bot est réveillé et au travail.".into() }; }
    if on == 0 { return if total > 1 { "Chut, tous les bots dorment.".into() } else { "Chut, ton bot dort.".into() }; }
    let off = total - on;
    format!("{on} bot{} au travail, {off} qui dor{}.", if on > 1 { "s" } else { "" }, if off > 1 { "ment" } else { "t" })
}

struct Tile { view: &'static str, name: &'static str, value: String, sub: String, points: Vec<f64>, faces: Vec<(String, String)> }

impl App {
    pub(super) fn page_home(&mut self, ui: &mut Ui) {
        let (o, me) = (self.overview.clone(), self.me.clone().unwrap_or_else(nil));
        if o.is_null() { return loading(ui); }
        let owner = o["scope"] == "owner";
        let (on, total) = (i(&o["bots"]["online"]) + i(&o["bots"]["starting"]), i(&o["bots"]["total"]));
        self.hello_card(ui, &first(&[&me["globalName"], &me["username"]]), on, total, owner);
        ui.add_space(8.0);

        let mut tiles = vec![];
        let p = self.monitor["process"].clone();
        if p.is_object() {
            let last = |k: &str| { let h = list(&p["history"]); h[h.len().saturating_sub(60)..].iter().map(|x| n(&x[k])).collect::<Vec<_>>() };
            tiles.push(Tile { view: "monitor", name: "RAM", value: mo(n(&p["ram"])), sub: format!("sur {}", mo(n(&p["ramLimit"]))), points: last("ram"), faces: vec![] });
            tiles.push(Tile { view: "monitor", name: "CPU", value: format!("{} %", dec(n(&p["cpu"]), 1)), sub: plural(i(&p["cores"]), "cœur"), points: last("cpu"), faces: vec![] });
        }
        if owner && self.live.is_object() {
            let l = list(&self.live["online"]);
            tiles.push(Tile { view: "live", name: "En direct", value: l.len().to_string(), sub: if l.len() > 1 { "personnes connectées" } else { "personne connectée" }.into(), points: vec![], faces: l.iter().take(6).map(|x| (s(&x["avatar"]), s(&x["name"]))).collect() });
        }
        let tile = |view, name, value: String, sub: &str| Tile { view, name, value, sub: sub.into(), points: vec![], faces: vec![] };
        if owner { tiles.push(tile("servers", "Serveurs", num(&o["servers"]["count"]), &plural(i(&o["clients"]), "client"))); }
        else {
            tiles.push(tile("servers", "Serveurs", list(&self.servers["servers"]).len().to_string(), "avec tes bots"));
            tiles.push(tile("bots", "Expirent bientôt", num(&o["expiringTotal"]), "dans les prochains jours"));
            tiles.push(tile("errors", "Erreurs", num(&self.errors["total"]), "dans le journal"));
        }
        grid(ui, tiles.len(), 190.0, 5, |ui, k| self.tile(ui, &tiles[k]));

        let bots = self.bots.clone();
        let mut watch: Vec<(Value, String, Tone)> = bots.iter().filter(|b| matches!(b["state"].as_str(), Some("offline" | "no_token" | "suspended" | "expired"))).map(|b| (b.clone(), state_of(b).0.into(), Tone::Bad)).collect();
        watch.extend(list(&o["expiring"]).iter().filter(|b| b["state"] != "expired").map(|b| (b.clone(), format!("expire dans {}", remaining(i(&b["remainingMs"]))), Tone::Warn)));
        watch.truncate(7);
        let last: Vec<Value> = list(&self.audit["entries"]).iter().take(7).cloned().collect();
        grid(ui, 2, 330.0, 2, |ui, k| if k == 0 {
            card(ui, "À surveiller", |ui| {
                ui.spacing_mut().item_spacing.y = 2.0;
                if watch.is_empty() { hint(ui, "Tout va bien : aucun bot arrêté par erreur, aucun abonnement qui se termine."); }
                for (b, t, tone) in &watch { self.watch_row(ui, b, t, *tone); }
            });
        } else {
            card(ui, "Dernières actions", |ui| {
                if last.is_empty() { hint(ui, "Rien pour l’instant."); }
                for e in &last {
                    let c = sk(ui);
                    ui.spacing_mut().item_spacing.y = 1.0;
                    text(ui, first(&[&e["detail"], &e["action"]]), strong(13.5), c.text);
                    hint(ui, format!("{}, {}", s(&e["actor"]), ago(i(&e["at"]))));
                    ui.add_space(6.0);
                }
            });
        });
        if owner { self.maintenance(ui, &o["maintenance"]); }
    }

    fn hello_card(&mut self, ui: &mut Ui, name: &str, on: i64, total: i64, owner: bool) {
        let bots = self.bots.clone();
        let up: Vec<&Value> = bots.iter().filter(|b| awake(b)).take(8).collect();
        let w = ui.available_width();
        let faces = w > 820.0 && !up.is_empty();
        let slot = ui.painter().add(egui::Shape::Noop);
        let r = egui::Frame::NONE.inner_margin(egui::Margin::symmetric(28, 26)).show(ui, |ui| {
            ui.set_min_width(w - 56.0);
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 28.0;
                ring(ui, on, total);
                ui.vertical(|ui| {
                    ui.set_width((ui.available_width() - if faces { 270.0 } else { 0.0 }).max(150.0));
                    ui.spacing_mut().item_spacing = vec2(8.0, 6.0);
                    ui.add_space(8.0);
                    text(ui, format!("Salut {name} !"), title(27.0), Color32::WHITE);
                    text(ui, hello(on, total), body(15.0), rgba(255, 255, 255, 0.94));
                    ui.add_space(6.0);
                    wrap(ui, |ui| {
                        if btn(if owner { "Gérer les bots" } else { "Gérer mes bots" }).look(Look::White).show(ui).clicked() { self.go(Route::page("bots")); }
                        let free = !self.is_busy("bulk") && total > 0;
                        if btn("Tout démarrer").look(Look::Clear).enabled(free).show(ui).clicked() { self.bulk("start"); }
                        if btn("Tout redémarrer").look(Look::Clear).enabled(free).show(ui).clicked() { self.bulk("restart"); }
                    });
                });
            });
        }).response.rect;
        ui.painter().set(slot, egui::Shape::Vec(hello_glass(ui, r)));
        if faces {
            for (k, b) in up.iter().enumerate() {
                let (c, l) = (k % 4, k / 4);
                let rows = up.len().div_ceil(4) as f32;
                let q = Rect::from_min_size(pos2(r.right() - 268.0 + c as f32 * 60.0, r.center().y - rows * 30.0 + 4.0 + l as f32 * 60.0), Vec2::splat(52.0));
                let resp = hit(ui, q, ("copain", k), &name_of(b), false).on_hover_text(name_of(b));
                let up = warmth(ui, &resp) * if sk(ui).moving { 4.0 } else { 0.0 };
                self.badge(ui.painter(), q.translate(vec2(0.0, -up)), &s(&b["product"]), &s(&b["avatar"]), true);
                focus(ui.painter(), &resp, q, 17.0);
                if resp.clicked() { self.go(Route::bot(i(&b["id"]), "apercu")); }
            }
        }
    }

    fn tile(&mut self, ui: &mut Ui, t: &Tile) {
        let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 132.0), Sense::hover());
        let resp = hit(ui, r, ("tuile", t.name), &format!("{} : {} {}", t.name, t.value, t.sub), false);
        let k = sk(ui);
        let h = warmth(ui, &resp);
        let r = r.translate(vec2(0.0, if k.moving { -3.0 * h } else { 0.0 }));
        ui.painter().extend(glass(ui.ctx(), r, 26.0, Glass::Card));
        if h > 0.0 { ui.painter().rect_filled(r, 26.0, fade(k.hover, h)); }
        let p = ui.painter();
        put_text(p, at(r, 19.0, 14.0, r.width() - 38.0, 20.0), Align2::LEFT_CENTER, t.name, strong(13.0), k.text2);
        put_text(p, at(r, 19.0, 34.0, r.width() - 38.0, 32.0), Align2::LEFT_CENTER, &t.value, title(25.0), k.text);
        put_text(p, at(r, 19.0, 66.0, r.width() - 38.0, 18.0), Align2::LEFT_CENTER, &t.sub, body(12.5), k.muted);
        spark(p, Rect::from_min_max(pos2(r.left() + 19.0, r.bottom() - 40.0), pos2(r.right() - 19.0, r.bottom() - 13.0)), &t.points, k.accent);
        for (j, (a, name)) in t.faces.iter().enumerate() { let q = Rect::from_min_size(pos2(r.left() + 19.0 + j as f32 * 22.0, r.bottom() - 42.0), Vec2::splat(29.0)); let p = ui.painter().clone(); p.circle_filled(q.center(), 16.0, k.on); self.face(&p, q, a, name); }
        focus(ui.painter(), &resp, r, 26.0);
        if resp.clicked() { self.go(Route::page(t.view)); }
    }

    fn watch_row(&mut self, ui: &mut Ui, b: &Value, t: &str, tone: Tone) {
        let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 44.0), Sense::hover());
        let id = i(&b["id"]);
        let resp = hit(ui, r, ("surveille", id), &format!("{} : {t}", name_of(b)), false);
        let k = sk(ui);
        if resp.hovered() { ui.painter().rect_filled(r.expand2(vec2(6.0, 0.0)), 14.0, k.hover); }
        self.badge(ui.painter(), at(r, 0.0, 6.0, 32.0, 32.0), &s(&b["product"]), &s(&b["avatar"]), awake(b));
        let z = pill_size(ui.ctx(), t, false);
        pill_at(ui.painter(), corner(r, z), t, tone, false);
        put_text(ui.painter(), Rect::from_min_max(pos2(r.left() + 42.0, r.top()), pos2(r.right() - z.x - 8.0, r.bottom())), Align2::LEFT_CENTER, &name_of(b), strong(14.0), k.text);
        focus(ui.painter(), &resp, r, 12.0);
        if resp.clicked() { self.go(Route::bot(id, "apercu")); }
    }

    fn maintenance(&mut self, ui: &mut Ui, m: &Value) {
        let on = b(&m["enabled"]);
        card(ui, "", |ui| {
            ui.horizontal(|ui| { heading(ui, "Maintenance de la boutique"); pill(ui, if on { "Activée" } else { "Désactivée" }, if on { Tone::Warn } else { Tone::Ok }, true); });
            if on {
                let since = i(&m["since"]);
                hint(ui, format!("Les clients ne peuvent plus acheter ni renouveler. Message montré : « {} »{}", s(&m["message"]), if since > 0 { format!(", {}", ago(since)) } else { String::new() }));
                if btn("Arrêter la maintenance").small().danger().enabled(!self.is_busy("maintenance")).show(ui).clicked() {
                    self.confirm("Arrêter la maintenance ?", "Les achats et renouvellements seront de nouveau possibles.", "Arrêter", false, |a| a.post("maintenance", "/api/maintenance", json!({ "enabled": false }), |a, _| a.load_all()));
                }
                return;
            }
            hint(ui, "Bloque les achats et les renouvellements pendant que tu travailles.");
            ui.horizontal(|ui| {
                let z = btn("Activer").small().size(ui.ctx()).x;
                ui.scope(|ui| { ui.set_max_width((ui.available_width() - z - 8.0).min(520.0)); let t = self.form.entry("maintenance").or_default(); field(ui, "maintenance", t, Field { hint: "Message montré aux clients (facultatif)", ..Default::default() }); });
                if btn("Activer").small().danger().enabled(!self.is_busy("maintenance")).show(ui).clicked() {
                    let t = self.form.get("maintenance").cloned().unwrap_or_default();
                    self.post("maintenance", "/api/maintenance", json!({ "enabled": true, "message": t.trim() }), |a, _| { a.form.remove("maintenance"); a.load_all(); });
                }
            });
        });
    }

    /// La page des bots sans bot choisi.
    pub(super) fn page_pick(&mut self, ui: &mut Ui) {
        let any = !self.bots.is_empty();
        ui.add_space((ui.available_height() * 0.28).max(40.0));
        let w = ui.available_width();
        let side = ((w - 520.0) / 2.0).max(0.0);
        egui::Frame::NONE.inner_margin(egui::Margin::symmetric(side.min(127.0) as i8, 0)).show(ui, |ui| boxed(ui, Glass::Card, 30.0, 26.0, |ui| {
            ui.vertical_centered(|ui| {
                let k = sk(ui);
                text(ui, if any { "Choisis un bot dans la liste" } else if self.overview.is_null() { "Chargement…" } else { "Pas encore de bot" }, title(22.0), k.text);
                hint(ui, if any { "Clic droit sur un bot pour le démarrer, l’arrêter ou le redémarrer." } else { "Tes bots apparaîtront ici dès que tu en auras un." });
            });
            if !any { return; }
            ui.add_space(10.0);
            let all = [btn("Tout démarrer"), btn("Tout redémarrer"), btn("Tout arrêter").danger()];
            let w: f32 = all.iter().map(|b| b.size(ui.ctx()).x + 8.0).sum();
            let free = !self.is_busy("bulk");
            ui.horizontal(|ui| {
                ui.add_space(((ui.available_width() - w) / 2.0).max(0.0));
                for (b, what) in all.into_iter().zip(["start", "restart", "stop"]) { if b.enabled(free).show(ui).clicked() { self.bulk(what); } }
            });
        }));
    }
}

/// La carte d'accueil : le même verre, teinté violet et bleu. Toujours sombre dessous, son texte est blanc.
fn hello_glass(ui: &Ui, r: Rect) -> Vec<egui::Shape> {
    let (a, b, c) = (rgb(88, 64, 212), rgb(104, 80, 218), rgb(28, 104, 146));
    vec![
        shadow(r, 34.0, 12.0, 40.0, rgba(24, 10, 90, 0.34)),
        sheet(ui.ctx(), r, 34.0, soft::under(true, false)),
        egui::epaint::RectShape::filled(r, 34, Color32::WHITE.gamma_multiply(0.58)).with_texture(hello_texture(ui.ctx(), a, b, c), Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0))).into(),
        rim(r, 34.0),
    ]
}
fn hello_texture(ctx: &egui::Context, a: Color32, b: Color32, c: Color32) -> TextureId {
    let id = egui::Id::unique("accueil-verre");
    if let Some(t) = ctx.data(|d| d.get_temp::<TextureHandle>(id)) { return t.id(); }
    let (w, h) = (96usize, 32usize);
    let px = (0..w * h).map(|q| {
        let (x, y) = ((q % w) as f32 / w as f32, (q / w) as f32 / h as f32);
        let t = (x * 0.88 + y * 0.12).clamp(0.0, 1.0);
        let base = if t < 0.48 { mix(a, b, t / 0.48) } else { mix(b, c, (t - 0.48) / 0.52) };
        let d = (((x - 0.12) / 0.6).powi(2) + ((y + 0.3) / 0.9).powi(2)).sqrt();
        mix(base, Color32::WHITE, 0.16 * (1.0 - d).clamp(0.0, 1.0))
    }).collect();
    let t = ctx.load_texture("accueil", ColorImage::new([w, h], px), egui::TextureOptions::LINEAR);
    let n = t.id();
    ctx.data_mut(|d| d.insert_temp(id, t));
    n
}

#[cfg(test)]
mod tests {
    #[test]
    fn words() {
        assert_eq!(super::hello(8, 10), "8 bots au travail, 2 qui dorment.");
        assert_eq!(super::hello(1, 2), "1 bot au travail, 1 qui dort.");
        assert_eq!(super::hello(1, 1), "Ton bot est réveillé et au travail.");
    }
}
