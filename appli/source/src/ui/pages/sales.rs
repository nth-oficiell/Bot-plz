//! Les ventes, pour les owners.
use super::{bot::day, *};

impl App {
    pub(super) fn page_sales(&mut self, ui: &mut Ui) {
        let d = self.sales.clone();
        if d.is_null() { return loading(ui); }
        let (m, old) = (n(&d["month"]["total"]), n(&d["lastMonth"]["total"]));
        let gap = ((m - old) * 100.0).round() / 100.0;
        let tiles = [
            ("Aujourd’hui", euros(n(&d["today"]["total"])), plural(i(&d["today"]["orders"]), "vente")),
            ("Ce mois-ci", euros(m), if m > 0.0 || old > 0.0 { format!("{}{} par rapport au mois dernier", if gap >= 0.0 { "+" } else { "" }, euros(gap)) } else { plural(i(&d["month"]["orders"]), "vente") }),
            ("En tout", euros(n(&d["total"])), format!("{}, {}", plural(i(&d["orders"]), "vente"), plural(i(&d["clients"]), "client"))),
            ("En attente", euros(n(&d["waiting"]["total"])), plural(i(&d["waiting"]["count"]), "commande")),
        ];
        grid(ui, 4, 180.0, 4, |ui, k| stat(ui, tiles[k].0, &tiles[k].1, &tiles[k].2, None, None));
        card(ui, "", |ui| {
            ui.horizontal(|ui| {
                heading(ui, "Argent reçu, en euros");
                right(ui, |ui| if let Some(k) = seg(ui, "ventes", &[("day", "30 jours"), ("month", "12 mois")], if self.by_month { "month" } else { "day" }, false) { self.by_month = k == "month"; });
            });
            let all = list(&d[if self.by_month { "months" } else { "days" }]);
            if all.iter().any(|x| i(&x["orders"]) > 0) {
                let c = super::bot::pair(&sk(ui)).0;
                let v: Vec<Bar> = all.iter().map(|x| { let l = day(&s(&x["date"])); Bar { tip: format!("{l} : {}, {}", euros(n(&x["total"])), plural(i(&x["orders"]), "vente")), label: l, values: vec![n(&x["total"])] } }).collect();
                bars(ui, if self.by_month { "Argent reçu par mois" } else { "Argent reçu par jour" }, &v, &[c], false);
            } else { hint(ui, "Aucune vente sur cette période."); }
            fold(ui, "ventes", "Voir le tableau", |ui| {
                let rows: Vec<Vec<String>> = all.iter().rev().map(|x| vec![fr_date(&s(&x["date"])), num(&x["orders"]), euros(n(&x["total"]))]).collect();
                table(ui, "ventes", &[if self.by_month { "Mois" } else { "Jour" }, "Ventes", "Total"], &rows);
            });
        });
        let best = list(&d["products"]).iter().map(|p| n(&p["total"])).fold(1.0, f64::max);
        grid(ui, 2, 340.0, 2, |ui, k| if k == 0 {
            card(ui, "Bots les plus vendus", |ui| {
                let all = list(&d["products"]);
                if all.is_empty() { hint(ui, "Rien vendu pour l’instant."); }
                for p in all.iter().take(10) {
                    let name = s(&p["product"]);
                    let pic = s(&self.state["shop"]["avatars"][&name]);
                    let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 38.0), Sense::hover());
                    let c = sk(ui);
                    self.badge(ui.painter(), at(r, 0.0, 2.0, 34.0, 34.0), &name, &pic, true);
                    let e = euros(n(&p["total"]));
                    let w = sized(ui.ctx(), &e, strong(14.0)).x + 6.0;
                    put_text(ui.painter(), corner(r, vec2(w, 30.0)), Align2::RIGHT_CENTER, &e, strong(14.0), c.text);
                    let room = r.width() - 44.0 - w;
                    put_text(ui.painter(), at(r, 44.0, 0.0, room, 20.0), Align2::LEFT_CENTER, &name, strong(14.0), c.text);
                    let again = i(&p["renewed"]);
                    put_text(ui.painter(), at(r, 44.0, 19.0, room, 18.0), Align2::LEFT_CENTER, &format!("{}{}", plural(i(&p["sold"]), "vendu"), if again > 0 { format!(", {}", plural(again, "renouvelé")) } else { String::new() }), body(12.5), c.muted);
                    meter(ui, (n(&p["total"]) / best) as f32, product_color(&name));
                    ui.add_space(2.0);
                }
            });
        } else {
            card(ui, "Dernières ventes", |ui| {
                let all = list(&d["recent"]);
                if all.is_empty() { hint(ui, "Rien vendu pour l’instant."); }
                for o in all.iter().take(10) { self.order(ui, o); }
            });
        });
        let wait = list(&d["waiting"]["list"]);
        if !wait.is_empty() { card(ui, "Commandes en attente", |ui| for o in wait { self.order(ui, o); }); }
        hint(ui, "Seules les commandes acceptées comptent. Un bot offert avec /add bot, /drop ou /calendrier n’est pas une vente.");
    }
    fn order(&mut self, ui: &mut Ui, o: &Value) {
        let what = list(&o["items"]).iter().map(|x| format!("{} ({}{})", s(&x["product"]), s(&x["label"]), if i(&x["qty"]) > 1 { format!(", x{}", i(&x["qty"])) } else { String::new() })).collect::<Vec<_>>().join(", ");
        let sub = format!("{what}{}{}", if b(&o["renew"]) { ", renouvellement" } else { "" }, if b(&o["coupon"]) { format!(", code {}", s(&o["coupon"])) } else { String::new() });
        let end = match o["status"].as_str().unwrap_or("") { "accepted" => format!("{}, {}", s(&o["method"]), ago(i(&o["at"]))), "awaiting_payment" => "Pas encore payée".into(), "awaiting_proof" => "Attend la capture".into(), "proof_sent" => "À accepter sur Discord".into(), _ => String::new() };
        let (name, pic) = (s(&o["user"]["name"]), s(&o["user"]["avatar"]));
        self.list_row(ui, |a, ui| { let (r, _) = ui.allocate_exact_size(Vec2::splat(36.0), Sense::hover()); let q = ui.painter().clone(); a.face(&q, r, &pic, &name); }, &name, &sub, 150.0, |_, ui| Self::side(ui, &euros(n(&o["total"])), &end));
        if o["status"] == "accepted" && self.owner() {
            let id = s(&o["id"]);
            // Un renouvellement n'arrête pas le bot : il perd seulement les mois payés.
            let what = if b(&o["renew"]) { "les mois ajoutés sont retirés (le bot tourne encore s’il lui reste du temps)" } else { "ses bots s’arrêtent" };
            if btn("Rembourser").small().danger().enabled(!self.is_busy("refund")).show(ui).clicked() {
                self.confirm("Rembourser cette commande ?", format!("La commande {id} de {name} sort des ventes, {what} et le client reçoit un message. L’argent, tu le rends toi-même."), "Rembourser", true, move |a| {
                    a.post("refund", "/api/refund", json!({ "id": id }), |a, _| { a.due_sales = 0.0; a.toast("Commande remboursée, client prévenu.", Tone::Ok); });
                });
            }
        }
    }
}
