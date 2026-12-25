//! En direct et Performances.
use super::*;

impl App {
    fn person(&mut self, ui: &mut Ui, p: &Value, extra: Option<&str>, big: &str, small: &str) {
        let name = first(&[&p["name"], &p["username"], &p["id"]]);
        let bots = if i(&p["bots"]) > 0 { plural(i(&p["bots"]), "bot") } else { "aucun bot".into() };
        let mut sub = format!("@{}, {bots}", first(&[&p["username"], &p["id"]]));
        if let Some(t) = extra { sub += &format!("\n{t}"); }
        let pic = s(&p["avatar"]);
        let who = if b(&p["owner"]) { format!("{name} (owner)") } else { name.clone() };
        self.list_row(ui, |a, ui| { let (r, _) = ui.allocate_exact_size(Vec2::splat(40.0), Sense::hover()); let q = ui.painter().clone(); a.face(&q, r, &pic, &name); }, &who, &sub, 110.0, |_, ui| Self::side(ui, big, small));
    }
    pub(super) fn page_live(&mut self, ui: &mut Ui) {
        let d = self.live.clone();
        if d.is_null() { return loading(ui); }
        let on = list(&d["online"]);
        let apps = on.iter().filter(|p| list(&p["places"]).iter().any(|x| b(&x["app"]))).count();
        let tiles = [("Connectés maintenant", on.len().to_string()), ("Sur l’appli", apps.to_string()), ("Visiteurs sans compte", num(&d["visitors"]))];
        grid(ui, 3, 180.0, 3, |ui, k| stat(ui, tiles[k].0, &tiles[k].1, "", None, (k == 0 && !on.is_empty()).then_some(Tone::Ok)));
        card(ui, "En ligne", |ui| {
            if on.is_empty() { hint(ui, "Personne en ce moment."); }
            for p in on {
                let places = list(&p["places"]).iter().map(|x| format!("{} : {}", if b(&x["app"]) { "Appli" } else { "Site" }, s(&x["page"]))).collect::<Vec<_>>().join(", ");
                self.person(ui, p, Some(&places), &duration(i(&d["at"]) - i(&p["since"])), "connecté");
            }
        });
        let gone = list(&d["gone"]);
        if !gone.is_empty() { card(ui, "Partis dans les dernières 24 heures", |ui| for p in gone { self.person(ui, p, None, "Parti", &ago(i(&p["last"]))); }); }
        hint(ui, "La liste se met à jour toutes les 5 secondes et repart de zéro quand le manager redémarre.");
    }

    pub(super) fn page_monitor(&mut self, ui: &mut Ui) {
        let m = self.monitor.clone();
        if m.is_null() { return loading(ui); }
        let p = &m["process"];
        if p.is_object() {
            let (ram, max, cpu, cores, lag) = (n(&p["ram"]), n(&p["ramLimit"]).max(1.0), n(&p["cpu"]), n(&p["cores"]).max(1.0), n(&p["lag"]));
            grid(ui, 4, 180.0, 4, |ui, k| match k {
                0 => stat(ui, "RAM", &mo(ram), &format!("sur {} disponibles", mo(max)), Some(ram / max), None),
                1 => stat(ui, "CPU", &format!("{} %", dec(cpu, 1)), &format!("100 % = un cœur, la machine en a {}", dec(cores, 0)), Some(cpu / cores / 100.0), None),
                2 => stat(ui, "Retard interne", &format!("{} ms", dec(lag, 1)), if lag > 100.0 { "Les bots répondent lentement" } else { "Les bots répondent vite" }, None, (lag > 100.0).then_some(Tone::Warn)),
                _ => stat(ui, "En marche depuis", &duration(i(&p["uptime"])), &format!("Node {}", s(&p["node"])), None, None),
            });
            let pts = |k: &str| list(&p["history"]).iter().map(|x| (i(&x["at"]), n(&x[k]))).collect::<Vec<_>>();
            grid(ui, 2, 340.0, 2, |ui, k| if k == 0 { line_chart(ui, "RAM (Mo)", &pts("ram"), "Mo", 0.0) } else { line_chart(ui, "CPU (%)", &pts("cpu"), "%", 4.0) });
            hint(ui, "Mesuré toutes les 5 secondes. Le manager et tous les bots tournent dans le même programme : la RAM et le CPU sont communs, on ne peut pas les séparer par bot.");
            ui.add_space(8.0);
        }
        let bots = list(&m["bots"]);
        if bots.is_empty() { empty(ui, "Aucun bot", "Tes bots apparaîtront ici."); } else { card(ui, "Bots", |ui| self.monitor_table(ui, bots)); }
        if m["lines"].is_array() {
            let t: Vec<String> = list(&m["lines"]).iter().map(|l| format!("{} {}", hour(i(&l["at"])), s(&l["text"]))).collect();
            card(ui, "Console", |ui| code(ui, "console", &if t.is_empty() { "Aucun message.".to_string() } else { t.join("\n") }, 320.0, true));
        }
    }
    fn monitor_table(&mut self, ui: &mut Ui, bots: &[Value]) {
        let k = sk(ui);
        let w = ui.available_width();
        // Les colonnes les moins utiles partent les premières quand la place manque.
        let heads: Vec<(&str, f32)> = [("État", 96.0), ("Latence", 74.0), ("Événements/min", 112.0), ("Serveurs", 74.0), ("Membres", 74.0), ("En ligne depuis", 112.0)].into_iter().scan(190.0, |x, h| { *x += h.1; Some((*x <= w, h)) }).filter(|x| x.0).map(|x| x.1).collect();
        let name_w = w - heads.iter().map(|h| h.1).sum::<f32>();
        ui.spacing_mut().item_spacing.y = 0.0;
        for row in 0..=bots.len() {
            let (r, _) = ui.allocate_exact_size(vec2(w, if row == 0 { 28.0 } else { 44.0 }), Sense::hover());
            if row > 0 { ui.painter().hline(r.x_range(), r.top(), egui::Stroke::new(1.0, k.line)); }
            let mut x = r.left() + name_w;
            let mut cells: Vec<String> = heads.iter().map(|h| h.0.to_string()).collect();
            if row > 0 {
                let t = &bots[row - 1];
                let (id, up) = (i(&t["id"]), b(&t["up"]));
                let or = |v: String| if up { v } else { "—".to_string() };
                let resp = hit(ui, r, ("perf", id), &format!("Performances de {}", s(&t["name"])), false);
                if resp.hovered() { ui.painter().rect_filled(r.expand2(vec2(8.0, 0.0)), 12.0, k.hover); }
                self.badge(ui.painter(), at(r, 0.0, 7.0, 30.0, 30.0), &s(&t["product"]), &s(&t["avatar"]), up);
                put_text(ui.painter(), at(r, 40.0, 0.0, name_w - 48.0, 44.0), Align2::LEFT_CENTER, &s(&t["name"]), strong(13.5), k.text);
                cells = vec![if up { "En ligne" } else { "Arrêté" }.into(), if t["ping"].is_number() { format!("{} ms", num(&t["ping"])) } else { "—".into() }, or(num(&t["events"])), or(num(&t["guilds"])), or(num(&t["members"])), or(duration(i(&t["uptime"])))];
                if resp.clicked() { self.go(Route::bot(id, "perf")); }
            } else { put_text(ui.painter(), r, Align2::LEFT_CENTER, "Bot", strong(12.5), k.text2); }
            for (j, h) in heads.iter().enumerate() {
                let q = Rect::from_min_size(pos2(x, r.top()), vec2(h.1 - 6.0, r.height()));
                x += h.1;
                if row > 0 && j == 0 { let on = cells[0] == "En ligne"; let z = pill_size(ui.ctx(), &cells[0], true); pill_at(ui.painter(), corner(q, z), &cells[0], if on { Tone::Ok } else { Tone::Muted }, true); }
                else { put_text(ui.painter(), q, Align2::RIGHT_CENTER, &cells[j], if row == 0 { strong(12.5) } else { body(13.0) }, if row == 0 { k.text2 } else { k.text }); }
            }
        }
    }
}
