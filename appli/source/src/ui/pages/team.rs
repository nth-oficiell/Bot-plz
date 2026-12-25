//! Tickets du support, équipe à droits limités et partage d'accès à un bot.
use super::*;

const RIGHTS: [(&str, &str); 5] = [("bots", "Voir, démarrer, arrêter et régler tous les bots"), ("errors", "Voir et vider les erreurs"), ("tickets", "Lire et répondre aux tickets"), ("blacklist", "Gérer la blacklist"), ("sales", "Voir les ventes et rembourser")];
fn good_id(t: &str) -> bool { (17..=20).contains(&t.len()) && t.bytes().all(|c| c.is_ascii_digit()) }

impl App {
    pub(crate) fn load_tickets(&mut self) {
        self.load("tickets", "/api/tickets", |a, v| a.tickets = Rc::new(v));
        let open = s(&self.ticket["ticket"]["channelId"]);
        if !open.is_empty() { self.open_ticket(open); }
    }
    fn open_ticket(&mut self, id: String) {
        self.load("ticket", format!("/api/tickets?id={}", enc(&id)), |a, v| a.ticket = Rc::new(v));
    }

    pub(super) fn page_tickets(&mut self, ui: &mut Ui) {
        let d = self.tickets.clone();
        if d.is_null() { return loading(ui); }
        let all = list(&d["tickets"]).to_vec();
        card(ui, &format!("Tickets ouverts ({})", all.len()), |ui| {
            if all.is_empty() { hint(ui, "Aucun ticket ouvert. Ceux de ton serveur de support apparaîtront ici."); }
            for t in all.iter() {
                let id = s(&t["channelId"]);
                let head = format!("{} (n°{})", first(&[&t["title"], &t["type"]]), s(&t["id"]));
                let mut sub = format!("{}, ouvert par {} {}", s(&t["type"]), s(&t["user"]), ago(i(&t["createdAt"])));
                if b(&t["claimedBy"]) { sub += &format!(", pris par {}", s(&t["claimedBy"])); }
                self.list_row(ui, |_, ui| { let (r, _) = ui.allocate_exact_size(Vec2::splat(36.0), Sense::hover()); tile(ui.painter(), ico::CLOCK, r, rgb(47, 125, 246)) }, &head, &sub, 84.0,
                    |a, ui| if btn("Ouvrir").small().show(ui).clicked() { a.open_ticket(id.clone()); });
            }
        });
        let t = self.ticket.clone();
        if !t.is_object() || !b(&t["ok"]) { return; }
        let cid = s(&t["ticket"]["channelId"]);
        card(ui, &format!("{} (n°{})", first(&[&t["ticket"]["title"], &json!("Ticket")]), s(&t["ticket"]["id"])), |ui| {
            let msgs = list(&t["messages"]).to_vec();
            if msgs.is_empty() { hint(ui, "Pas encore de message."); }
            for m in msgs.iter() {
                let who = format!("{}{}, {}", s(&m["author"]), if b(&m["bot"]) { " (bot)" } else { "" }, ago(i(&m["at"])));
                row_box(ui, |ui| { let k = sk(ui); ui.vertical(|ui| { text(ui, &who, strong(13.0), k.text); text(ui, first(&[&m["text"], &json!("…")]), body(13.0), k.muted); }); });
            }
            ui.add_space(6.0);
            label(ui, "Ta réponse, envoyée par le bot avec ton nom");
            field(ui, "tk-text", self.form.entry("tk-text").or_default(), Field { hint: "Écris ta réponse…", name: "Ta réponse", max: 1800, rows: 3, ..Default::default() });
            let txt = self.form.get("tk-text").map(|x| x.trim().to_string()).unwrap_or_default();
            wrap(ui, |ui| {
                let c1 = cid.clone();
                if btn("Envoyer").small().primary().enabled(!txt.is_empty() && !self.is_busy("tk")).show(ui).clicked() {
                    self.post("tk", "/api/tickets/reply", json!({ "id": c1, "text": txt }), |a, _| { a.form.remove("tk-text"); a.load_tickets(); });
                }
                let c2 = cid.clone();
                if btn("Fermer le ticket").small().danger().show(ui).clicked() {
                    self.confirm("Fermer ce ticket ?", "Le salon du ticket sera supprimé sur Discord. Ça ne peut pas être annulé.", "Fermer", true, move |a| a.post("tk", "/api/tickets/close", json!({ "id": c2 }), |a, _| { a.ticket = nil(); a.load_tickets(); }));
                }
            });
        });
    }

    /// Dans « Mon compte », pour les owners.
    pub(super) fn team_card(&mut self, ui: &mut Ui) {
        let d = self.team.clone();
        if !d.is_object() { return; }
        card(ui, "Équipe", |ui| {
            hint(ui, "Donne à quelqu’un une partie des droits d’owner. Jamais le manager, les fichiers, la maintenance, la suppression ou la prolongation des bots.");
            for m in list(&d["members"]).to_vec() {
                let id = s(&m["id"]);
                let rights: Vec<String> = list(&m["rights"]).iter().map(|r| RIGHTS.iter().find(|x| x.0 == s(r)).map(|x| x.1.to_string()).unwrap_or(s(r))).collect();
                self.list_row(ui, |_, ui| { let (r, _) = ui.allocate_exact_size(Vec2::splat(36.0), Sense::hover()); tile(ui.painter(), ico::USER, r, rgb(113, 113, 122)) }, &format!("{} ({id})", s(&m["name"])), &rights.join(", "), 170.0, |a, ui| {
                    wrap(ui, |ui| {
                        if btn("Modifier").small().show(ui).clicked() {
                            a.form.insert("tm-id", id.clone());
                            for (k, _) in RIGHTS { a.form.insert(Box::leak(format!("tm-{k}").into_boxed_str()), if list(&m["rights"]).iter().any(|r| s(r) == k) { "1".into() } else { String::new() }); }
                        }
                        let i2 = id.clone();
                        if btn("Retirer").small().danger().show(ui).clicked() { a.post("team", "/api/team", json!({ "userId": i2, "rights": [] }), |a, _| a.load_all()); }
                    });
                });
            }
            label(ui, "Identifiant Discord");
            field(ui, "tm-id", self.form.entry("tm-id").or_default(), Field { hint: "Ex. 123456789012345678", name: "Identifiant Discord", max: 20, ..Default::default() });
            let mut chosen = vec![];
            for (k, name) in RIGHTS {
                let key: &'static str = Box::leak(format!("tm-{k}").into_boxed_str());
                let mut on = self.form.get(key).is_some_and(|v| !v.is_empty());
                if option(ui, &mut on, name, "", true) { self.form.insert(key, if on { "1".into() } else { String::new() }); }
                if on { chosen.push(k); }
            }
            let id = self.form.get("tm-id").map(|x| x.trim().to_string()).unwrap_or_default();
            if btn("Enregistrer dans l’équipe").small().primary().enabled(good_id(&id) && !chosen.is_empty() && !self.is_busy("team")).show(ui).clicked() {
                self.post("team", "/api/team", json!({ "userId": id, "rights": chosen }), |a, _| { a.form.remove("tm-id"); for (k, _) in RIGHTS { a.form.remove(format!("tm-{k}").as_str()); } a.load_all(); });
            }
        });
    }

    /// Sur la page d'un bot : le client (ou un owner) donne l'accès à des amis.
    pub(super) fn share_card(&mut self, ui: &mut Ui, d: &Value) {
        let id = i(&d["id"]);
        if b(&d["sharedWithMe"]) { hint(ui, format!("Ce bot t’a été partagé par {}. Tu peux le gérer, mais pas changer son token.", first(&[&d["owner"]["globalName"], &d["owner"]["username"], &json!("son propriétaire")]))); }
        if !b(&d["canShare"]) { return; }
        card(ui, "Partager l’accès", |ui| {
            hint(ui, "Un ami peut gérer ce bot avec son compte Discord (démarrer, régler, voir les erreurs). Il ne peut pas changer le token ni le partager. 5 personnes au plus.");
            for u in list(&d["shared"]).to_vec() {
                let uid = s(&u["id"]);
                self.list_row(ui, |_, ui| { let (r, _) = ui.allocate_exact_size(Vec2::splat(36.0), Sense::hover()); tile(ui.painter(), ico::USER, r, rgb(113, 113, 122)) }, &s(&u["name"]), &uid, 84.0, |a, ui| {
                    let u2 = uid.clone();
                    if btn("Retirer").small().danger().show(ui).clicked() { a.post("share", format!("/api/bots/{id}/share"), json!({ "userId": u2, "remove": true }), move |a, _| a.load_bot()); }
                });
            }
            label(ui, "Identifiant Discord de ton ami");
            field(ui, "sh-id", self.form.entry("sh-id").or_default(), Field { hint: "Ex. 123456789012345678", name: "Identifiant Discord de ton ami", max: 20, ..Default::default() });
            let uid = self.form.get("sh-id").map(|x| x.trim().to_string()).unwrap_or_default();
            if btn("Partager").small().primary().enabled(good_id(&uid) && !self.is_busy("share")).show(ui).clicked() {
                self.post("share", format!("/api/bots/{id}/share"), json!({ "userId": uid }), move |a, _| { a.form.remove("sh-id"); a.load_bot(); });
            }
        });
    }
}
