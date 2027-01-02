//! La page d'un bot : aperçu, réglages, statistiques, performances, erreurs, débogage.
use super::*;

const TYPES: [(&str, &str); 6] = [("Playing", "Joue à"), ("Watching", "Regarde"), ("Listening", "Écoute"), ("Competing", "Participe à"), ("Streaming", "En stream"), ("Custom", "Texte libre")];
const PRESENCES: [(&str, &str); 4] = [("online", "En ligne"), ("idle", "Inactif"), ("dnd", "Ne pas déranger"), ("invisible", "Invisible")];
fn pairs(l: &[(&str, &str)]) -> Vec<(String, String)> { l.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect() }

impl App {
    pub(crate) fn tabs(&self, d: &Value) -> Vec<(&'static str, &'static str)> {
        let mut t = vec![("apercu", "Aperçu")];
        if b(&d["guildSettings"]) { t.push(("reglages", "Réglages")); }
        if b(&d["botSettings"]) { t.push(("config", "Configuration")); }
        if b(&d["stats"]) { t.push(("stats", "Statistiques")); }
        t.extend([("perf", "Performances"), ("erreurs", "Erreurs")]);
        if self.owner() && b(&d["stats"]) && !off_limits(&s(&d["product"])) { t.push(("debug", "Débogage")); }
        t
    }

    pub(super) fn page_bot(&mut self, ui: &mut Ui) {
        let d = self.detail.clone();
        if d.is_null() { return loading(ui); }
        let id = i(&d["id"]);
        if self.form_for != id {
            self.form_for = id;
            self.form.retain(|k, _| *k == "maintenance");
            let st = &d["status"];
            for (k, v) in [("name", s(&d["name"])), ("status", s(&st["text"])), ("type", first(&[&st["type"], &json!("Playing")])), ("presence", first(&[&st["presence"], &json!("online")])), ("days", "30".into()), ("reason", String::new())] { self.form.insert(k, v); }
        }
        self.bot_head(ui, &d);
        if d["state"] == "retired" { boxed(ui, Glass::Card, 20.0, 14.0, |ui| { let k = sk(ui); text(ui, "Ce bot n’est plus proposé. Ses données sont gardées.", strong(14.0), k.bad); }); }
        if b(&d["suspended"]) { boxed(ui, Glass::Card, 20.0, 14.0, |ui| { let k = sk(ui); let r = s(&d["suspendedReason"]); text(ui, format!("Bot suspendu. {}", if r.is_empty() { "Contacte le support.".into() } else { r }), strong(14.0), k.bad); }); }
        let tabs = self.tabs(&d);
        let narrow = ui.available_width() < 560.0;
        if narrow {
            let all: Vec<_> = tabs.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
            if let Some(t) = select(ui, "onglets", &all, &self.route.tab.clone(), "", "Page du bot", true) { self.open_bot_tab(&t); }
        } else if let Some(t) = seg(ui, "onglets", &tabs, &self.route.tab.clone(), false) { self.open_bot_tab(&t); }
        ui.add_space(6.0);
        match self.route.tab.as_str() {
            "reglages" => { if self.pick_server(ui, &d, "Ces réglages ne valent que pour ce serveur.") { self.settings_page(ui) } }
            "config" => self.settings_page(ui),
            "stats" => self.bot_stats(ui, &d),
            "perf" => self.bot_perf(ui),
            "erreurs" => self.bot_errors(ui, &d),
            "debug" => self.bot_debug(ui),
            _ => self.bot_home(ui, &d),
        }
    }
    fn open_bot_tab(&mut self, t: &str) { let gid = if matches!(t, "reglages" | "stats") { self.route.gid.clone() } else { String::new() }; self.go(Route { tab: t.into(), gid, section: String::new(), ..self.route.clone() }); }

    fn bot_head(&mut self, ui: &mut Ui, d: &Value) {
        let id = i(&d["id"]);
        let k = sk(ui);
        let free = !self.is_busy(&format!("bot{id}"));
        let (up, no) = (awake(d), blocked(d));
        let url = s(&d["invite"]);
        ui.horizontal_wrapped(|ui| {
            ui.spacing_mut().item_spacing.x = 14.0;
            let (r, _) = ui.allocate_exact_size(Vec2::splat(64.0), Sense::hover());
            self.badge(ui.painter(), r, &s(&d["product"]), &s(&d["avatar"]), up);
            let acts = if up { 250.0 } else { 130.0 } + if url.is_empty() { 0.0 } else { 150.0 };
            let (st, tone) = state_of(d);
            ui.vertical(|ui| {
                ui.set_width((ui.available_width() - acts).max(220.0));
                ui.spacing_mut().item_spacing.y = 2.0;
                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    let w = (ui.available_width() - pill_size(ui.ctx(), st, true).x - 12.0).max(60.0);
                    let t = name_of(d);
                    let z = sized(ui.ctx(), &t, title(25.0));
                    let (r, _) = ui.allocate_exact_size(vec2(z.x.min(w), z.y), Sense::hover());
                    put_text(ui.painter(), r.expand2(vec2(1.0, 0.0)), Align2::LEFT_CENTER, &t, title(25.0), k.text);
                    pill(ui, st, tone, true);
                });
                let tag = s(&d["tag"]);
                hint(ui, format!("{}, bot n°{id}{}", s(&d["product"]), if tag.is_empty() { String::new() } else { format!(", {tag}") }));
            });
            ui.spacing_mut().item_spacing.x = 8.0;
            if up {
                if btn("Redémarrer").enabled(free && !no).show(ui).clicked() { self.act("restart", id); }
                if btn("Arrêter").danger().enabled(free).show(ui).clicked() { self.act("stop", id); }
            } else if btn("Démarrer").primary().enabled(free && !no).show(ui).clicked() { self.act("start", id); }
            if !url.is_empty() && btn("Inviter le bot").show(ui).clicked() { self.out.push(Out::Open(url)); }
        });
    }

    fn bot_home(&mut self, ui: &mut Ui, d: &Value) {
        let id = i(&d["id"]);
        let o = &d["owner"];
        let left = if d["remainingMs"].is_number() { format!(" ({})", remaining(i(&d["remainingMs"]))) } else { String::new() };
        let facts = [
            ("Propriétaire", { let t = first(&[&o["globalName"], &o["username"], &o["id"]]); if t.is_empty() { "—".into() } else { t } }),
            ("Expire le", if b(&d["expired"]) { "Expiré".into() } else { format!("{}{left}", date(i(&d["expiresAt"]))) }),
            ("Serveurs", if b(&d["online"]) { count(&d["guilds"]) } else { "—".into() }),
            ("Token", if b(&d["hasToken"]) { "Enregistré".into() } else { "Manquant".into() }),
        ];
        self.facts(ui, &facts.iter().map(|(a, b)| (a.to_string(), b.clone())).collect::<Vec<_>>());
        grid(ui, 2, 340.0, 2, |ui, k| if k == 0 {
            card(ui, "Serveurs", |ui| {
                let all = list(&d["servers"]);
                if all.is_empty() { hint(ui, if b(&d["online"]) { "Ce bot n’est dans aucun serveur." } else { "Le bot doit être en ligne pour afficher ses serveurs." }); }
                for x in all.iter().take(60) {
                    let gid = s(&x["id"]);
                    self.list_row(ui, |a, ui| a.server_icon(ui, 40.0, x), &s(&x["name"]), &format!("{} membres", count(&x["members"])), if b(&d["stats"]) { 176.0 } else { 80.0 }, |a, ui| {
                        if b(&d["guildSettings"]) && btn("Régler").small().name(format!("Régler {}", s(&x["name"]))).show(ui).clicked() { a.go(Route { gid: gid.clone(), ..Route::bot(id, "reglages") }); }
                        if b(&d["stats"]) && btn("Chiffres").small().ghost().name(format!("Statistiques de {}", s(&x["name"]))).show(ui).clicked() { a.go(Route { gid: gid.clone(), ..Route::bot(id, "stats") }); }
                    });
                }
            });
        } else { self.identity(ui, d); });
        self.share_card(ui, d);
        if self.owner() { self.owner_tools(ui, d); } else { hint(ui, "Pour renouveler ce bot, utilise /renewbot sur Discord."); }
        let code = s(&d["code"]);
        if !code.is_empty() {
            card(ui, "Code de récupération", |ui| {
                hint(ui, "Garde-le pour toi. Il te rend ton bot si ton compte Discord est banni, avec /recupbot.");
                ui.horizontal(|ui| {
                    self.secret(ui, &code);
                    if btn("Copier").small().icon(ico::COPY).show(ui).clicked() { self.out.push(Out::Copy(code.clone())); self.toast("Code copié.", Tone::Ok); }
                });
            });
        }
    }
    /// Le code caché sous une poussière. Un clic la souffle, un autre la remet.
    fn secret(&mut self, ui: &mut Ui, code: &str) {
        let w = sized(ui.ctx(), code, mono(17.0)).x + 40.0;
        let (r, _) = ui.allocate_exact_size(vec2(w.min(ui.available_width() - 110.0).max(120.0), 44.0), Sense::hover());
        let resp = hit(ui, r, "code", if self.code_open { "Cacher le code de récupération" } else { "Voir le code de récupération" }, self.code_open);
        if resp.clicked() { self.code_open = !self.code_open; }
        let k = sk(ui);
        let t = ui.ctx().animate_bool_with_time(resp.id.with("poussière"), self.code_open, if k.moving { 0.55 } else { 0.0 });
        ui.painter().extend(glass(ui.ctx(), r, 14.0, Glass::Inner));
        if t > 0.0 { put_text(ui.painter(), r, Align2::CENTER_CENTER, code, mono(17.0), fade(k.text, t)); }
        if t < 1.0 {
            let p = ui.painter().with_clip_rect(r);
            let from = resp.hover_pos().unwrap_or(r.center());
            let mut seed = 7u32;
            let mut next = || { seed = seed.wrapping_mul(1664525).wrapping_add(1013904223); (seed >> 8) as f32 / 16777216.0 };
            for q in 0..(r.area() / 13.0) as usize {
                let c = pos2(r.left() + next() * r.width(), r.top() + next() * r.height());
                let col = [k.text, k.text2, k.accent, rgb(34, 211, 238), rgb(255, 122, 217)][q % 5];
                p.circle_filled(c + (c - from).normalized() * t * 60.0, 0.6 + next() * 0.7, fade(col, (1.0 - t) * (0.5 + next() * 0.5)));
            }
        }
        focus(ui.painter(), &resp, r, 14.0);
    }

    fn text_form(&mut self, ui: &mut Ui, key: &'static str, name: &str, hold: &str, max: usize) -> egui::Response {
        let t = self.form.entry(key).or_default();
        field(ui, key, t, Field { hint: hold, name, max, ..Default::default() })
    }
    fn val(&self, k: &str) -> String { self.form.get(k).cloned().unwrap_or_default() }

    fn identity(&mut self, ui: &mut Ui, d: &Value) {
        let id = i(&d["id"]);
        card(ui, "Identité", |ui| {
            label(ui, "Nom du bot sur le panel");
            ui.horizontal(|ui| {
                let z = btn("Renommer").small().size(ui.ctx()).x;
                let r = ui.scope(|ui| { ui.set_max_width(ui.available_width() - z - 8.0); self.text_form(ui, "name", "Nom du bot sur le panel", &s(&d["product"]), 40) }).inner;
                let ok = !self.val("name").trim().is_empty() && self.val("name").trim() != s(&d["name"]);
                let go = btn("Renommer").small().enabled(ok && !self.is_busy("rename")).show(ui).clicked() || ok && entered(ui, &r);
                if go { self.post("rename", format!("/api/bots/{id}/rename"), json!({ "name": self.val("name").trim() }), move |a, _| a.after_act(id)); }
            });
            ui.add_space(4.0);
            label(ui, "Statut affiché dans Discord");
            self.text_form(ui, "status", "Statut affiché dans Discord", "+help", 128);
            grid(ui, 2, 130.0, 2, |ui, k| {
                let (key, name, all) = if k == 0 { ("type", "Type", pairs(&TYPES)) } else { ("presence", "Disponibilité", pairs(&PRESENCES)) };
                ui.spacing_mut().item_spacing.y = 5.0;
                label(ui, name);
                if let Some(v) = select(ui, key, &all, &self.val(key), "Choisir…", name, true) { self.form.insert(key, v); }
            });
            wrap(ui, |ui| {
                if btn("Enregistrer le statut").small().primary().enabled(!self.is_busy("status")).show(ui).clicked() {
                    self.post("status", format!("/api/bots/{id}/status"), json!({ "text": self.val("status"), "type": self.val("type"), "presence": self.val("presence") }), move |a, _| a.after_act(id));
                }
                if btn("Changer le token").small().show(ui).clicked() { self.ask = Ask::Token; self.ask_text.clear(); self.ask_new = true; }
            });
        });
    }

    fn owner_tools(&mut self, ui: &mut Ui, d: &Value) {
        let id = i(&d["id"]);
        card(ui, "Options owner", |ui| grid(ui, 3, 250.0, 3, |ui, k| {
            let c = sk(ui);
            ui.spacing_mut().item_spacing.y = 7.0;
            match k {
                0 => {
                    text(ui, "Prolonger l’abonnement", strong(14.0), c.text);
                    ui.horizontal(|ui| {
                        ui.scope(|ui| { ui.set_max_width(ui.available_width() - 90.0); let all: Vec<_> = [1, 7, 30, 90, 180, 365].iter().map(|x| (x.to_string(), plural(*x, "jour"))).collect(); if let Some(v) = select(ui, "days", &all, &self.val("days"), "", "Nombre de jours", true) { self.form.insert("days", v); } });
                        if btn("Ajouter").small().enabled(!self.is_busy("extend")).show(ui).clicked() { self.post("extend", format!("/api/bots/{id}/extend"), json!({ "days": self.val("days").parse::<i64>().unwrap_or(30) }), move |a, _| a.after_act(id)); }
                    });
                }
                1 if b(&d["suspended"]) => {
                    text(ui, "Bot suspendu", strong(14.0), c.text);
                    if btn("Réactiver le bot").small().primary().enabled(!self.is_busy(&format!("bot{id}"))).show(ui).clicked() { self.act("unsuspend", id); }
                }
                1 => {
                    text(ui, "Suspendre le bot", strong(14.0), c.text);
                    ui.horizontal(|ui| {
                        ui.scope(|ui| { ui.set_max_width(ui.available_width() - 110.0); self.text_form(ui, "reason", "Raison de la suspension", "Raison (facultatif)", 300); });
                        if btn("Suspendre").small().danger().enabled(!self.is_busy("suspend")).show(ui).clicked() { self.post("suspend", format!("/api/bots/{id}/suspend"), json!({ "reason": self.val("reason").trim() }), move |a, _| { a.form.remove("reason"); a.after_act(id) }); }
                    });
                }
                _ => {
                    text(ui, "Supprimer le bot", strong(14.0), c.text);
                    hint(ui, "Définitif : le bot est arrêté et son abonnement est supprimé.");
                    if btn("Supprimer le bot").small().danger().show(ui).clicked() {
                        self.confirm("Supprimer le bot ?", format!("Le bot « {} » n°{id} sera arrêté, son abonnement et son dossier seront supprimés définitivement.", name_of(d)), "Supprimer définitivement", true, move |a| {
                            a.post("delete", format!("/api/bots/{id}/delete"), json!({ "confirm": "SUPPRIMER" }), |a, _| { a.drop_draft(); a.go(Route::page("bots")); a.load_all(); });
                        });
                    }
                }
            }
        }));
    }

    pub(super) fn facts(&mut self, ui: &mut Ui, all: &[(String, String)]) {
        grid(ui, all.len(), 150.0, 4, |ui, k| { boxed(ui, Glass::Card, 18.0, egui::Margin::symmetric(14, 11), |ui| { let c = sk(ui); ui.spacing_mut().item_spacing.y = 2.0; text(ui, &all[k].0, body(12.0), c.muted); text(ui, &all[k].1, strong(14.0), c.text); }); });
    }

    /// Le choix du serveur. Faux s'il n'y en a pas.
    fn pick_server(&mut self, ui: &mut Ui, d: &Value, note: &str) -> bool {
        let all = list(&d["servers"]);
        if all.is_empty() { empty(ui, "Aucun serveur à régler", if b(&d["online"]) { "Invite d’abord le bot sur un serveur." } else { "Démarre le bot pour voir ses serveurs et leurs réglages." }); return false; }
        let now = self.route.gid.clone();
        ui.horizontal(|ui| {
            if let Some(x) = all.iter().find(|x| s(&x["id"]) == now) { self.server_icon(ui, 36.0, x); }
            let opts: Vec<_> = all.iter().map(|x| (s(&x["id"]), format!("{} ({} membres)", s(&x["name"]), count(&x["members"])))).collect();
            ui.scope(|ui| { ui.set_max_width(320.0f32.min(ui.available_width())); if let Some(g) = select(ui, "serveur", &opts, &now, "Choisir un serveur", "Serveur", true) { self.go(Route { gid: g, ..self.route.clone() }); } });
            if ui.available_width() > 200.0 { hint(ui, note); }
        });
        ui.add_space(4.0);
        true
    }

    fn bot_stats(&mut self, ui: &mut Ui, d: &Value) {
        if !self.pick_server(ui, d, "") { return; }
        let c = self.stats.clone();
        if let Some(k) = seg(ui, "période", &[("7", "7 jours"), ("30", "30 jours")], &self.stats_days.to_string(), false) { self.stats_days = k.parse().unwrap_or(7); self.load_stats(); }
        if c.is_null() { return loading(ui); }
        if !b(&c["since"]) { return empty(ui, "Pas encore de chiffres pour ce serveur", "Le bot compte à partir de maintenant : reviens demain."); }
        let off = |k: &str| list(&c["unavailable"]).iter().any(|x| x == k);
        let t = &c["totals"];
        let one = |name: &str, k: &str| if off(k) { (name.to_string(), "—".to_string(), "Non suivi par ce bot".to_string()) } else { (name.to_string(), count(&t[k]), String::new()) };
        let mut tiles = vec![one("Arrivées", "joins"), one("Départs", "leaves")];
        if !off("joins") && !off("leaves") { let net = n(&t["joins"]) - n(&t["leaves"]); tiles.push(("Solde".into(), format!("{}{}", if net > 0.0 { "+" } else { "" }, dec(net, 0)), if net >= 0.0 { "membres gagnés".into() } else { "membres perdus".into() })); }
        tiles.push(one("Messages", "messages"));
        let parts: Vec<String> = [("bans", "ban"), ("kicks", "kick"), ("timeouts", "mute")].iter().filter(|(k, _)| !off(k)).map(|(k, w)| plural(i(&t[*k]), w)).collect();
        tiles.push(if parts.is_empty() { ("Sanctions".into(), "—".into(), "Non suivi par ce bot".into()) } else { ("Sanctions".into(), dec(n(&t["bans"]) + n(&t["kicks"]) + n(&t["timeouts"]), 0), parts.join(", ")) });
        ui.add_space(4.0);
        grid(ui, tiles.len(), 150.0, 5, |ui, k| stat(ui, &tiles[k].0, &tiles[k].1, &tiles[k].2, None, None));
        let days = list(&c["days"]);
        card(ui, "Arrivées et départs", |ui| {
            if off("joins") && off("leaves") { hint(ui, "Ce bot ne reçoit pas les arrivées et départs de Discord (intent « Server Members » non demandé), donc pas de graphique."); }
            else {
                let (a, z) = pair(&sk(ui));
                ui.horizontal(|ui| for (c, t) in [(a, "Arrivées"), (z, "Départs")] { let (r, _) = ui.allocate_exact_size(vec2(10.0, 10.0), Sense::hover()); ui.painter().rect_filled(r, 3.0, c); label(ui, t); });
                let all: Vec<Bar> = days.iter().map(|x| { let l = day(&s(&x["date"])); Bar { tip: format!("{l} : {}, {}", plural(i(&x["joins"]), "arrivée"), plural(i(&x["leaves"]), "départ")), label: l, values: vec![n(&x["joins"]), n(&x["leaves"])] } }).collect();
                bars(ui, "Arrivées et départs par jour", &all, &[a, z], true);
            }
            fold(ui, "stats", "Voir le tableau jour par jour", |ui| {
                let keys = ["joins", "leaves", "messages", "bans", "kicks", "timeouts"];
                let rows: Vec<Vec<String>> = days.iter().rev().map(|x| std::iter::once(fr_date(&s(&x["date"]))).chain(keys.iter().map(|k| if off(k) { "—".into() } else { count(&x[*k]) })).collect()).collect();
                table(ui, "stats", &["Jour", "Arrivées", "Départs", "Messages", "Bans", "Kicks", "Mutes"], &rows);
            });
            hint(ui, format!("Comptés depuis le {}. Gardés 30 jours. Les bans et kicks ne sont comptés que si le bot voit le journal de modération.", fr_date(&s(&c["since"]))));
        });
        // Le graphique des commandes (bot Gestion), comme +graphique sur Discord.
        let cm = &c["commands"];
        if cm.is_object() {
            card(ui, "Commandes", |ui| {
                let cd = list(&cm["days"]);
                let total: i64 = cd.iter().map(|x| i(&x["total"])).sum();
                if total == 0 { hint(ui, "Aucune commande utilisée sur cette période."); return; }
                let c1 = sk(ui).accent;
                let all: Vec<Bar> = cd.iter().map(|x| { let l = day(&s(&x["day"])); Bar { tip: format!("{l} : {}", plural(i(&x["total"]), "commande")), label: l, values: vec![n(&x["total"])] } }).collect();
                bars(ui, "Commandes par jour", &all, &[c1], true);
                let rows: Vec<Vec<String>> = list(&cm["top"]).iter().map(|x| vec![format!("+{}", s(&x["name"])), count(&x["count"])]).collect();
                table(ui, "cmd-top", &["Commande", "Utilisations"], &rows);
                hint(ui, format!("{} sur la période.", plural(total, "commande")));
            });
        }
    }

    fn bot_perf(&mut self, ui: &mut Ui) {
        let p = self.perf.clone();
        if p.is_null() { return loading(ui); }
        let up = b(&p["up"]);
        let or = |t: String| if up { t } else { "—".into() };
        let tiles = [
            ("Latence", if p["ping"].is_number() { format!("{} ms", num(&p["ping"])) } else { "—".into() }, if up { "entre le bot et Discord".to_string() } else { "Le bot est arrêté".into() }),
            ("Événements", or(num(&p["events"])), "reçus de Discord en une minute".into()),
            ("Membres", or(num(&p["members"])), format!("dans {}", plural(i(&p["guilds"]), "serveur"))),
            ("En ligne depuis", or(duration(i(&p["uptime"]))), "depuis la dernière connexion".into()),
        ];
        grid(ui, 4, 170.0, 4, |ui, k| stat(ui, tiles[k].0, &tiles[k].1, &tiles[k].2, None, None));
        let pts = |k: &str| list(&p["points"]).iter().filter(|x| x[k].is_number()).map(|x| (i(&x["at"]), n(&x[k]))).collect::<Vec<_>>();
        grid(ui, 2, 340.0, 2, |ui, k| if k == 0 { line_chart(ui, "Latence (ms)", &pts("ping"), "ms", 50.0) } else { line_chart(ui, "Événements reçus (toutes les 5 s)", &pts("events"), "événements", 4.0) });
    }

    fn bot_errors(&mut self, ui: &mut Ui, d: &Value) {
        let all = list(&d["errors"]);
        if all.is_empty() { return empty(ui, "Aucune erreur récente", "Ce bot tourne sans problème connu."); }
        for e in all { boxed(ui, Glass::Card, 20.0, 14.0, |ui| { let k = sk(ui); ui.horizontal(|ui| { pill(ui, &first(&[&e["source"], &json!("erreur")]), Tone::Bad, false); hint(ui, ago(i(&e["at"]))); }); copyable(ui, &s(&e["message"]), k.text); }); }
    }

    // -------------------------------------------------------------- débogage

    fn debug_act(&mut self, body: Value) {
        let r = self.route.clone();
        let what = s(&body["action"]);
        self.toast("C’est parti…", Tone::Muted);
        self.post("debug", format!("/api/bots/{}/debug", r.id), body, move |a, _| {
            if what == "file" { a.dbg_file = None; }
            if a.route.scope() != r.scope() { return; }
            if what == "sheet" { a.form.remove("dbg-own"); a.form.remove("dbg-end"); }
            if matches!(what.as_str(), "reconnect" | "file" | "sheet") { a.load_bot(); }
            a.load_debug();
        });
    }
    fn bot_debug(&mut self, ui: &mut Ui) {
        if !self.cfg_error.is_empty() { return empty(ui, "Débogage indisponible", &self.cfg_error.clone()); }
        let d = self.debug.clone();
        if d.is_null() { return loading(ui); }
        let up = b(&d["up"]);
        let free = !self.is_busy("debug");
        let facts: Vec<_> = list(&d["facts"]).iter().map(|x| { let k = s(&x[0]); let v = if k == "En ligne depuis" { if b(&x[1]) { duration(now() - i(&x[1])) } else { "—".into() } } else if x[1].is_number() { num(&x[1]) } else { s(&x[1]) }; (k, v) }).collect();
        self.facts(ui, &facts);
        grid(ui, 2, 330.0, 2, |ui, k| if k == 0 {
            card(ui, "Actions", |ui| {
                for (id, l, h, on, ask) in [("reconnect", "Reconnecter", "Coupe et relance le bot, comme un redémarrage", true, "Le bot sera hors ligne quelques secondes."), ("commands", "Renvoyer les commandes /", "Si une commande manque ou reste affichée par erreur sur Discord", up, "Discord remplace toutes les commandes / de ce bot par celles de son code."), ("memory", "Vider la mémoire", "Oublie les messages et les utilisateurs gardés, sans toucher aux données", up, "")] {
                    if btn(l).small().enabled(on && free).show(ui).clicked() { if ask.is_empty() { self.debug_act(json!({ "action": id })) } else { self.confirm(format!("{l} ?"), ask, "Continuer", false, move |a| a.debug_act(json!({ "action": id }))) } }
                    hint(ui, h);
                    ui.add_space(4.0);
                }
            });
        } else {
            card(ui, "Fiche du bot", |ui| {
                self.form.entry("dbg-own").or_insert_with(|| s(&d["sheet"]["ownerId"]));
                self.form.entry("dbg-end").or_insert_with(|| fr_date(&iso(i(&d["sheet"]["expiresAt"]))));
                label(ui, "Propriétaire (identifiant Discord)");
                self.text_form(ui, "dbg-own", "Propriétaire", "", 22);
                label(ui, "Dernier jour de l’abonnement");
                self.text_form(ui, "dbg-end", "Dernier jour de l’abonnement", "31/12/2027", 10);
                let end = read_date(&self.val("dbg-end"));
                if end.is_none() { let c = sk(ui).bad; text(ui, "Écris la date comme 31/12/2027.", body(12.5), c); }
                if btn("Enregistrer la fiche").small().primary().enabled(free && end.is_some()).show(ui).clicked() { self.debug_act(json!({ "action": "sheet", "ownerId": self.val("dbg-own").trim(), "until": end })); }
            });
        });
        let log = |l: &Value, none: &str| { let t: Vec<String> = list(l).iter().map(|x| format!("{} {}", hour(i(&x["at"])), s(&x["text"]))).collect(); if t.is_empty() { none.to_string() } else { t.join("\n") } };
        card(ui, "Console du bot", |ui| code(ui, "console", &log(&d["lines"], "Rien d’écrit depuis le démarrage du manager."), 260.0, true));
        card(ui, "Journal Discord", |ui| {
            hint(ui, "Tout ce que Discord envoie au bot et ce qu’il refuse. Jamais le contenu des messages. Il se coupe seul après 15 minutes.");
            let w = &d["watch"];
            let on = w.is_object();
            ui.horizontal(|ui| {
                if btn(if on { "Couper" } else { "Allumer" }).small().name(if on { "Couper le journal" } else { "Allumer le journal" }).enabled(free && (on || up)).show(ui).clicked() { self.debug_act(json!({ "action": if on { "unwatch" } else { "watch" } })); }
                if on { hint(ui, format!("encore {} min", ((i(&w["until"]) - now()) as f64 / 60000.0).ceil().max(1.0))); }
            });
            if on { code(ui, "journal", &log(&w["notes"], "Rien pour l’instant."), 260.0, true); }
        });
        card(ui, "Permissions par serveur", |ui| {
            let all = list(&d["guilds"]);
            if all.is_empty() { hint(ui, "Le bot doit être en ligne."); }
            for g in all {
                let miss: Vec<String> = list(&g["missing"]).iter().map(s).collect();
                let role = s(&g["role"]);
                let mut sub = if role.is_empty() { "Aucun rôle".into() } else { format!("Rôle le plus haut : {role}") };
                if i(&g["above"]) > 0 { sub += &format!(", {} au-dessus de lui", plural(i(&g["above"]), "rôle")); }
                if !miss.is_empty() { sub += &format!("\nIl manque : {}", miss.join(", ")); }
                let (t, tone) = if b(&g["admin"]) { ("Administrateur".into(), Tone::Ok) } else if miss.is_empty() { ("Tout est bon".into(), Tone::Ok) } else { (plural(miss.len() as i64, "manquante"), Tone::Warn) };
                self.list_row(ui, |_, _| {}, &s(&g["name"]), &sub, 130.0, |_, ui| { pill(ui, &t, tone, false); });
            }
        });
        card(ui, "Dernières erreurs", |ui| {
            let all = list(&d["errors"]);
            if all.is_empty() { hint(ui, "Aucune erreur."); }
            for (k, e) in all.iter().enumerate() {
                let t = s(&e["message"]);
                let head: String = t.lines().next().unwrap_or("").chars().take(140).collect();
                fold(ui, &format!("erreur{k}"), &format!("{head} ({})", ago(i(&e["at"]))), |ui| code(ui, &format!("pile{k}"), &format!("{t}\n{}", s(&e["stack"])), 220.0, false));
            }
        });
        card(ui, "Données du bot", |ui| {
            hint(ui, "Les fichiers où le bot garde ses réglages et ses listes. Enregistrer arrête le bot, change le fichier, puis le relance.");
            if let Some((name, old, mut t)) = self.dbg_file.clone() {
                heading(ui, &name);
                egui::ScrollArea::vertical().id_salt("données").max_height(420.0).show(ui, |ui| if field(ui, "données", &mut t, Field { name: &name, rows: 14, mono: true, max: 4_000_000, ..Default::default() }).changed() { self.dbg_file = Some((name.clone(), old.clone(), t.clone())); });
                ui.horizontal(|ui| {
                    if btn("Enregistrer et relancer").small().primary().enabled(free && t != old).show(ui).clicked() {
                        match serde_json::from_str::<Value>(&t) {
                            Err(e) => self.toast(format!("Le JSON a une erreur, ligne {}, colonne {}.", e.line(), e.column()), Tone::Bad),
                            Ok(_) => self.confirm("Enregistrer ce fichier ?", "Le bot s’arrête, le fichier change, puis le bot revient. Une donnée mal écrite peut bloquer une commande : l’ancienne version est gardée à côté.", "Enregistrer et relancer", false, move |a| a.debug_act(json!({ "action": "file", "name": name, "text": t }))),
                        }
                    }
                    if btn("Fermer").small().ghost().show(ui).clicked() { self.dbg_file = None; }
                });
                return;
            }
            let all = list(&d["files"]);
            if all.is_empty() { hint(ui, "Ce bot n’a pas encore de données."); }
            for x in all {
                let (name, lock) = (s(&x["name"]), s(&x["locked"]));
                self.list_row(ui, |_, _| {}, &name, &if lock.is_empty() { size(n(&x["size"])) } else { lock.clone() }, if lock.is_empty() { 80.0 } else { 0.0 }, |a, ui| if btn("Ouvrir").small().name(format!("Ouvrir {name}")).show(ui).clicked() {
                    let r = a.route.clone();
                    a.api("GET", format!("/api/bots/{}/debug?file={}", r.id, enc(&name)), None, move |a, v| match v { Ok(v) if a.route.scope() == r.scope() => a.dbg_file = Some((s(&v["name"]), s(&v["text"]), s(&v["text"]))), Ok(_) => {} Err(e) => a.toast(e, Tone::Bad) });
                });
            }
        });
        card(ui, "", |ui| fold(ui, "technique", "Configuration technique", |ui| {
            let l = |k: &str, none: &str| { let t: Vec<String> = list(&d[k]).iter().map(s).collect(); if t.is_empty() { none.to_string() } else { t.join(", ") } };
            hint(ui, format!("Intents : {}. Partials : {}.", l("intents", "—"), l("partials", "aucun")));
            code(ui, "config", &if d["config"].is_string() { s(&d["config"]) } else { serde_json::to_string_pretty(&d["config"]).unwrap_or_default() }, 300.0, false);
        }));
    }
}

pub(super) fn entered(ui: &Ui, r: &egui::Response) -> bool { r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) }
pub(super) fn copyable(ui: &mut Ui, t: &str, c: Color32) { ui.add(egui::Label::new(egui::RichText::new(t).font(body(13.5)).color(c)).selectable(true).wrap()); }
/// Deux couleurs qu'on distingue aussi quand on voit mal les couleurs.
pub(super) fn pair(k: &Skin) -> (Color32, Color32) { if k.dark { (rgb(120, 170, 255), rgb(255, 150, 90)) } else { (rgb(37, 105, 210), rgb(200, 84, 20)) } }
pub(super) fn day(iso: &str) -> String {
    let p: Vec<usize> = iso.split('-').filter_map(|x| x.parse().ok()).collect();
    match p[..] { [_, m, d] => format!("{d}/{m}"), [_, m] => month(m).into(), _ => iso.into() }
}
