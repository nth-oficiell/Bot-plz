//! Le manager : redémarrage, sauvegardes, réglages.
use super::*;

impl App {
    pub(crate) fn load_backups(&mut self) {
        // Un manager plus ancien n'a pas de sauvegardes : la carte ne s'affiche pas.
        self.api("GET", "/api/manager/backups", None, |a, r| a.backups = Rc::new(r.unwrap_or(json!({ "absent": true }))));
    }
    fn backup(&mut self, body: Value) {
        let back = s(&body["action"]) == "restore";
        self.post("backup", "/api/manager/backups", body, move |a, v| {
            if v["backups"].is_object() { a.backups = Rc::new(v["backups"].clone()); }
            a.backup_open = None;
            a.backup_form = None;
            if back { a.backups = nil(); a.come_back(); }
        });
    }

    pub(super) fn page_manager(&mut self, ui: &mut Ui) {
        let a = self.cfg["about"].clone();
        if a.is_object() {
            card(ui, "", |ui| ui.horizontal_wrapped(|ui| {
                ui.spacing_mut().item_spacing.x = 14.0;
                let (r, _) = ui.allocate_exact_size(Vec2::splat(56.0), Sense::hover());
                self.badge(ui.painter(), r, "Manager", &s(&a["avatar"]), true);
                ui.vertical(|ui| {
                    ui.set_width((ui.available_width() - 330.0).max(200.0));
                    ui.spacing_mut().item_spacing.y = 2.0;
                    ui.add_space(6.0);
                    let c = sk(ui);
                    text(ui, first(&[&a["tag"], &self.state["brand"]]), title(20.0), c.text);
                    let v = s(&a["sha"]);
                    hint(ui, format!("En marche depuis {}{}, Node {}", duration(i(&a["uptime"])), if v.is_empty() { String::new() } else { format!(", version {v}") }, s(&a["node"])));
                });
                ui.spacing_mut().item_spacing.x = 8.0;
                let can = b(&a["canRestart"]);
                let r = btn("Redémarrer le manager").enabled(can && self.back_left == 0).show(ui);
                if !can { r.on_hover_text("Redémarre le serveur depuis l’hébergeur"); }
                else if r.clicked() {
                    if self.dirty() { self.toast("Enregistre ou annule d’abord tes changements.", Tone::Bad); }
                    else { self.confirm("Redémarrer le manager ?", "Tous les bots s’arrêtent puis reviennent tout seuls, en une minute environ.", "Redémarrer", false, |a| a.post("manager", "/api/manager/restart", json!({ "confirm": true }), |a, _| a.come_back())); }
                }
                if btn("Console").ghost().name("Voir la console").show(ui).clicked() { self.go(Route::page("monitor")); }
            }));
        }
        // `ia` manque sur un manager plus ancien : la carte ne s'affiche pas.
        if let Some(on) = a["ia"].as_bool() {
            card(ui, "", |ui| {
                ui.horizontal(|ui| { heading(ui, "IA"); right(ui, |ui| {
                    if btn("Régler").small().ghost().name("Régler l’IA").show(ui).clicked() { self.go(Route::read("#/manager/ia")); }
                    if btn("Vérifier l’IA").small().enabled(on && !self.is_busy("ia")).show(ui).clicked() {
                        if self.dirty() { self.toast("Enregistre ou annule d’abord tes changements.", Tone::Bad); } else { self.post("ia", "/api/manager/ia", json!({}), |_, _| {}); }
                    }
                }); });
                hint(ui, if on { "Elle aide +setupall à reconnaître les salons d’un serveur." } else { "Pas encore réglée. Clique sur « Régler », mets ta clé, puis enregistre." });
            });
        }
        self.backups_card(ui);
        self.settings_page(ui);
        hint(ui, "Le code du manager et des bots se met à jour avec /sync. Son token se change seulement dans config.js, sur l’hébergeur.");
    }

    fn backups_card(&mut self, ui: &mut Ui) {
        let d = self.backups.clone();
        if d.is_null() || b(&d["absent"]) { return; }
        let all = list(&d["list"]);
        let free = !self.is_busy("backup");
        card(ui, "", |ui| {
            ui.horizontal(|ui| { heading(ui, "Sauvegardes"); right(ui, |ui| if btn("Sauvegarder maintenant").small().primary().enabled(free).show(ui).clicked() { self.backup(json!({ "action": "make" })); }); });
            let last = all.iter().find(|x| !b(&x["before"]));
            let left = i(&d["left"]);
            hint(ui, format!("{} Elles contiennent les ventes, les réglages et les données des bots, sauf Raid, Dmall, Everyone et Boost.{}", last.map(|x| format!("Dernière : {}.", ago(i(&x["at"])))).unwrap_or("Aucune sauvegarde pour l’instant.".into()), if left > 0 { format!(" {} laissé de côté : trop gros ou illisible.", plural(left, "fichier")) } else { String::new() }));
            let was = (b(&d["on"]), b(&d["copy"]), i(&d["keep"]));
            let mut f = self.backup_form.unwrap_or(was);
            option(ui, &mut f.0, "Sauvegarder tous les jours", "", true);
            option(ui, &mut f.1, "M’en envoyer une copie en MP chaque semaine", "À tous les owners, avec les tokens dedans", true);
            row(ui, "Nombre de sauvegardes gardées", "", 130.0, |ui| ui.scope(|ui| { ui.set_max_width(120.0); let opts: Vec<_> = [3, 7, 14, 30, 60, was.2].iter().collect::<BTreeSet<_>>().into_iter().map(|x| (x.to_string(), x.to_string())).collect(); if let Some(k) = select(ui, "garde", &opts, &f.2.to_string(), "", "Nombre de sauvegardes gardées", true) { f.2 = k.parse().unwrap_or(was.2); } }));
            self.backup_form = (f != was).then_some(f);
            if f != was { ui.horizontal(|ui| {
                if btn("Enregistrer").small().primary().name("Enregistrer les sauvegardes").enabled(free).show(ui).clicked() { self.backup(json!({ "action": "settings", "on": f.0, "copy": f.1, "keep": f.2 })); }
                if btn("Annuler").small().ghost().show(ui).clicked() { self.backup_form = None; }
            }); }
            if !all.is_empty() { fold(ui, "sauvegardes", &format!("Voir les {}", plural(all.len() as i64, "sauvegarde")), |ui| for x in all { self.backup_row(ui, x, b(&d["canRestore"]), free); }); }
            hint(ui, "Elles sont gardées sur l’hébergeur. S’il disparaît, elles disparaissent avec : garde une copie ailleurs de temps en temps.");
        });
    }
    fn backup_row(&mut self, ui: &mut Ui, x: &Value, can: bool, free: bool) {
        let name = s(&x["name"]);
        let when = date_hour(i(&x["at"]));
        let mine = self.backup_open.clone().filter(|o| o.0 == name);
        self.list_row(ui, |_, _| {}, &when, &format!("{}{}", size(n(&x["size"])), if b(&x["before"]) { ", faite juste avant une restauration" } else { "" }), if mine.is_some() { 0.0 } else { 320.0 }, |a, ui| {
            if btn("Supprimer").small().ghost().danger().name(format!("Supprimer la sauvegarde du {when}")).enabled(free).show(ui).clicked() { let n = name.clone(); a.confirm("Supprimer cette sauvegarde ?", "Elle ne pourra pas être récupérée.", "Supprimer", true, move |a| a.backup(json!({ "action": "delete", "name": n, "confirm": true }))); }
            if btn("Envoyer en MP").small().ghost().enabled(free).show(ui).clicked() { a.backup(json!({ "action": "send", "name": name })); }
            if btn("Restaurer").small().name(format!("Restaurer la sauvegarde du {when}")).enabled(can && free).show(ui).clicked() {
                let n = name.clone();
                a.api("GET", format!("/api/manager/backups?name={}", enc(&name)), None, move |a, r| match r { Ok(v) => a.backup_open = Some((n, Rc::new(v["bots"].clone()), String::new())), Err(e) => a.toast(e, Tone::Bad) });
            }
        });
        let Some((name, bots, mut pick)) = mine else { return };
        let mut opts = vec![(String::new(), "Tout : manager et bots".to_string())];
        opts.extend(list(&bots).iter().map(|x| (s(&x["id"]), format!("Seulement {} (n°{})", s(&x["name"]), s(&x["id"])))));
        label(ui, "Que veux-tu remettre ?");
        if let Some(k) = select(ui, "remettre", &opts, &pick, "", "Que veux-tu remettre", true) { pick = k; self.backup_open = Some((name.clone(), bots, pick.clone())); }
        ui.horizontal(|ui| {
            if btn("Remettre").small().primary().enabled(free).show(ui).clicked() {
                if self.dirty() { return self.toast("Enregistre ou annule d’abord tes changements.", Tone::Bad); }
                let one = pick.parse::<i64>().ok();
                let what = if one.is_some() { "Ses réglages et ses listes reviennent à cette date." } else { "Les ventes, clients, tokens et réglages reviennent à cette date. Ce qui a été fait depuis est perdu." };
                self.confirm(if one.is_some() { "Remettre les données de ce bot ?" } else { "Tout remettre comme avant ?" }, format!("{what} Le manager redémarre, et une sauvegarde de maintenant est gardée juste avant."), "Remettre", true, move |a| a.backup(json!({ "action": "restore", "name": name, "bot": one, "confirm": true })));
            }
            if btn("Annuler").small().ghost().show(ui).clicked() { self.backup_open = None; }
        });
    }
}
