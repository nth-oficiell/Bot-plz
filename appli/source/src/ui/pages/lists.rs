//! Serveurs, erreurs, historique, blacklist.
use super::{bot::{copyable, entered}, *};

fn action(a: &str) -> (&str, Tone) {
    use Tone::*;
    match a {
        "login" => ("Connexion", Muted), "logout_all" => ("Déconnexion partout", Warn), "start" => ("Démarrage", Ok), "stop" => ("Arrêt", Warn), "restart" => ("Redémarrage", Ok), "update" => ("Mise à jour", Ok), "token" => ("Token", Warn), "status" => ("Statut", Muted), "rename" => ("Renommage", Muted), "extend" => ("Prolongation", Ok), "suspend" => ("Suspension", Bad), "unsuspend" => ("Réactivation", Ok), "delete" => ("Suppression", Bad),
        "bulk_start" => ("Tout démarrer", Ok), "bulk_stop" => ("Tout arrêter", Warn), "bulk_restart" => ("Tout redémarrer", Ok), "bulk_update" => ("Tout mettre à jour", Ok), "bl_add" => ("Blacklist", Bad), "bl_remove" => ("Retrait blacklist", Ok), "maintenance" => ("Maintenance", Warn), "errors_clear" => ("Journal vidé", Muted), "files" => ("Fichier GitHub", Ok), "manager" => ("Manager", Warn), "debug" => ("Débogage", Warn), "gestion_config" => ("Réglages serveur", Muted), "bot_settings" => ("Réglages du bot", Muted), "backup" => ("Sauvegarde", Ok),
        "" => ("Action", Muted), a => (a, Muted),
    }
}
/// Les longues listes s'affichent par morceaux.
fn more(ui: &mut Ui, id: &str, total: usize) -> usize {
    let key = egui::Id::unique(("plus", id));
    let n = ui.ctx().data(|d| d.get_temp::<usize>(key)).unwrap_or(60);
    if total > n && btn(&format!("Voir la suite ({})", total - n)).small().show(ui).clicked() { ui.ctx().data_mut(|d| d.insert_temp(key, n + 100)); }
    n
}

impl App {
    pub(super) fn page_servers(&mut self, ui: &mut Ui) {
        let d = self.servers.clone();
        if d.is_null() { return loading(ui); }
        let all = list(&d["servers"]);
        let shown: Vec<&Value> = all.iter().filter(|x| has(&self.find, &[&x["name"]]) || list(&x["bots"]).iter().any(|b| has(&self.find, &[&b["name"]]))).collect();
        if shown.is_empty() { return empty(ui, "Aucun serveur trouvé", if self.find.is_empty() { "Les serveurs apparaissent quand les bots sont en ligne." } else { "Essaie une autre recherche." }); }
        card(ui, &if shown.len() == all.len() { plural(all.len() as i64, "serveur") } else { format!("{} sur {} serveurs", shown.len(), all.len()) }, |ui| {
            let n = more(ui, "serveurs", 0);
            for x in shown.iter().take(n) {
                let bots = if x["bots"].is_array() { list(&x["bots"]).iter().map(|b| if b.is_object() { let t = name_of(b); if t.is_empty() { format!("Bot n°{}", s(&b["id"])) } else { t } } else { s(b) }).collect::<Vec<_>>().join(", ") } else { plural(i(&x["bots"]), "bot") };
                let v = s(&x["vanity"]);
                let who = list(&x["who"]);
                let extra = i(&x["whoTotal"]) - who.len() as i64;
                self.list_row(ui, |a, ui| a.server_icon(ui, 42.0, x), &s(&x["name"]), &if v.is_empty() { bots } else { format!("{bots}, discord.gg/{v}") }, 90.0 + who.len() as f32 * 24.0 + if extra > 0 { 40.0 } else { 0.0 } + if v.is_empty() { 0.0 } else { 88.0 }, |a, ui| {
                    ui.allocate_ui(vec2(84.0, 40.0), |ui| Self::side(ui, &count(&x["members"]), "membres"));
                    if !v.is_empty() && btn("Ouvrir").small().ghost().name(format!("Ouvrir discord.gg/{v}")).show(ui).clicked() { a.out.push(Out::Open(format!("https://discord.gg/{}", enc(&v)))); }
                    if extra > 0 { hint(ui, format!("+{extra}")); }
                    ui.spacing_mut().item_spacing.x = -6.0;
                    for w in who.iter().rev() { a.badge_of(ui, 30.0, i(&w["id"]), &s(&w["product"]), &w["avatar"]); }
                });
            }
            more(ui, "serveurs", shown.len());
        });
    }

    pub(super) fn page_errors(&mut self, ui: &mut Ui) {
        let d = self.errors.clone();
        if d.is_null() { return loading(ui); }
        let owner = d["scope"] == "owner";
        let all: Vec<&Value> = list(&d["errors"]).iter().filter(|e| has(&self.find, &[&e["product"], &e["name"], &e["source"], &e["message"], &e["subId"]])).collect();
        let total = if self.find.trim().is_empty() && d["total"].is_number() { i(&d["total"]) } else { all.len() as i64 };
        ui.horizontal(|ui| {
            let mut opts = vec![(String::new(), "Tous les bots".to_string())];
            opts.extend(self.bots.iter().map(|b| (s(&b["id"]), format!("n°{}, {}", s(&b["id"]), name_of(b)))));
            if owner { opts.push(("manager".into(), "Manager (pas un bot)".into())); }
            ui.scope(|ui| { ui.set_max_width(260.0); if let Some(k) = select(ui, "erreurs-de", &opts, &self.error_bot.clone(), "Tous les bots", "Erreurs de", true) { self.error_bot = k; self.errors = nil(); self.loading.remove("errors"); self.load_all(); } });
            hint(ui, if total > all.len() as i64 { format!("{}, {} affichées", plural(total, "erreur"), all.len()) } else { plural(total, "erreur") });
            if owner { right(ui, |ui| if btn("Vider le journal").small().danger().enabled(total > 0).show(ui).clicked() { self.confirm("Vider le journal ?", "Toutes les erreurs enregistrées seront effacées.", "Vider le journal", true, |a| a.post("clear", "/api/errors/clear", json!({}), |a, _| a.load_all())); }); }
        });
        ui.add_space(4.0);
        if all.is_empty() { return empty(ui, "Aucune erreur", if self.error_bot.is_empty() && self.find.is_empty() { "Tout tourne sans problème connu." } else { "Rien pour cette recherche." }); }
        for (k, e) in all.iter().enumerate() {
            let id = i(&e["subId"]);
            boxed(ui, Glass::Card, 20.0, 14.0, |ui| {
                ui.horizontal_wrapped(|ui| {
                    self.badge_of(ui, 28.0, id, &s(&e["product"]), &Value::Null);
                    pill(ui, &first(&[&e["source"], &json!("erreur")]), Tone::Bad, false);
                    let c = sk(ui);
                    text(ui, if id > 0 { let t = first(&[&e["name"], &e["product"]]); if t.is_empty() { format!("Bot n°{id}") } else { format!("{t}, n°{id}") } } else { "Manager".into() }, strong(13.5), c.text);
                    hint(ui, ago(i(&e["at"])));
                    if self.owner() && id > 0 && btn("Voir le bot").small().ghost().name(format!("Voir le bot n°{id}")).show(ui).clicked() { self.go(Route::bot(id, "apercu")); }
                });
                let c = sk(ui).text;
                copyable(ui, &s(&e["message"]), c);
                let t = s(&e["stack"]);
                if !t.is_empty() { fold(ui, &format!("pile{k}"), "Détails techniques", |ui| code(ui, &format!("pile{k}"), &t, 220.0, false)); }
            });
        }
    }

    pub(super) fn page_audit(&mut self, ui: &mut Ui) {
        let d = self.audit.clone();
        if d.is_null() { return loading(ui); }
        let all: Vec<&Value> = list(&d["entries"]).iter().filter(|e| has(&self.find, &[&e["action"], &e["detail"], &e["actor"], &e["product"], &e["subId"]])).collect();
        if all.is_empty() { return empty(ui, if self.find.is_empty() { "Aucune action" } else { "Rien trouvé" }, "Les actions faites depuis le panel et l’appli apparaissent ici."); }
        let n = more(ui, "historique", 0);
        for e in all.iter().take(n) {
            let a = s(&e["action"]);
            let (t, tone) = action(&a);
            let mut sub = format!("{}, par {}", ago(i(&e["at"])), first(&[&e["actor"], &json!("—")]));
            for k in ["product", "subId"] { let v = s(&e[k]); if !v.is_empty() { sub += &if k == "subId" { format!(", n°{v}") } else { format!(", {v}") }; } }
            boxed(ui, Glass::Card, 20.0, egui::Margin::symmetric(14, 10), |ui| ui.horizontal(|ui| {
                self.badge_of(ui, 34.0, i(&e["subId"]), &s(&e["product"]), &Value::Null);
                let c = sk(ui);
                let z = pill_size(ui.ctx(), t, false).x;
                ui.vertical(|ui| { ui.set_width((ui.available_width() - z - 12.0).max(100.0)); ui.spacing_mut().item_spacing.y = 1.0; text(ui, first(&[&e["detail"], &json!(t)]), strong(14.0), c.text); hint(ui, sub); });
                right(ui, |ui| pill(ui, t, tone, false));
            }));
        }
        more(ui, "historique", all.len());
    }

    pub(super) fn page_blacklist(&mut self, ui: &mut Ui) {
        let d = self.blacklist.clone();
        if d.is_null() { return loading(ui); }
        card(ui, "Blacklister une personne", |ui| {
            hint(ui, "Bannie de tous les serveurs de tous les bots, et bannie de nouveau si elle revient.");
            let mut enter = false;
            grid(ui, 2, 220.0, 2, |ui, k| {
                let (key, name, hold, max) = if k == 0 { ("bl-id", "Identifiant Discord de la personne", "Ex. 123456789012345678", 21) } else { ("bl-why", "Raison (facultatif)", "Ex. Spam, arnaque…", 300) };
                ui.spacing_mut().item_spacing.y = 5.0;
                label(ui, name);
                let r = field(ui, key, self.form.entry(key).or_default(), Field { hint: hold, name, max, ..Default::default() });
                enter |= entered(ui, &r);
            });
            let id = self.form.get("bl-id").map(|t| t.trim().to_string()).unwrap_or_default();
            let good = (15..=21).contains(&id.len()) && id.bytes().all(|c| c.is_ascii_digit());
            if btn("Blacklister partout").small().danger().enabled(good && !self.is_busy("bl")).show(ui).clicked() || enter && good {
                let why = self.form.get("bl-why").map(|t| t.trim().to_string()).unwrap_or_default();
                self.confirm("Blacklister cette personne ?", format!("La personne {id} sera bannie de tous les serveurs de tous les bots."), "Blacklister partout", true, move |a| a.post("bl", "/api/blacklist", json!({ "userId": id, "reason": why }), |a, _| { a.form.remove("bl-id"); a.form.remove("bl-why"); a.load_all(); }));
            }
        });
        let mut all: Vec<(Value, String, i64)> = list(&d["items"]).iter().map(|e| (e.clone(), "Blacklist globale".into(), 0)).collect();
        for l in list(&d["botLists"]) { all.extend(list(&l["items"]).iter().map(|e| (e.clone(), format!("Bot n°{}, {}", s(&l["subId"]), s(&l["name"])), i(&l["subId"])))); }
        let from_bots = all.iter().any(|x| x.2 > 0);
        let total = all.len();
        all.retain(|(e, from, _)| has(&self.find, &[&e["username"], &e["id"], &e["reason"], &e["by"], &json!(from)]));
        card(ui, &if all.len() == total { format!("Personnes blacklistées ({total})") } else { format!("Personnes blacklistées ({} sur {total})", all.len()) }, |ui| {
            if from_bots { hint(ui, "Les lignes d’un bot Blacklist se retirent avec « unblacklist » sur Discord."); }
            if all.is_empty() { hint(ui, if total > 0 { "Rien pour cette recherche." } else { "Personne pour l’instant." }); }
            for (e, from, sub) in all.iter().take(300) {
                let id = s(&e["id"]);
                let mut t = from.clone();
                if b(&e["reason"]) { t += &format!(". Raison : {}", s(&e["reason"])); }
                t += &if b(&e["at"]) { format!(". Ajout {}", ago(i(&e["at"]))) } else { String::new() };
                if b(&e["by"]) { t += &format!(", par {}", s(&e["by"])); }
                self.list_row(ui, |a, ui| if *sub > 0 { a.badge_of(ui, 36.0, *sub, "Blacklist", &Value::Null) } else { let (r, _) = ui.allocate_exact_size(Vec2::splat(36.0), Sense::hover()); tile(ui.painter(), ico::BLOCK, r, rgb(75, 85, 99)) },
                    &format!("{} ({id})", first(&[&e["username"], &json!("Nom inconnu")])), &t, if *sub == 0 { 84.0 } else { 0.0 }, |a, ui| if btn("Retirer").small().name(format!("Retirer {id} de la blacklist")).show(ui).clicked() {
                        a.confirm("Retirer de la blacklist ?", format!("La personne {id} sera débannie de tous les serveurs."), "Retirer", false, move |a| a.post("bl", "/api/blacklist/remove", json!({ "userId": id }), |a, _| a.load_all()));
                    });
            }
        });
    }
}
