//! Mon compte et les réglages de l'appli.
use super::{bot::entered, *};

/// Les couleurs de l'île : nom, puis la couleur.
pub const ISLE: [(&str, &str, u32); 7] = [("nuit", "Nuit", 0x2c264e), ("violet", "Violet", 0x5b3fd0), ("ocean", "Océan", 0x0f6fa8), ("menthe", "Menthe", 0x12806a), ("rose", "Rose", 0xb0357c), ("braise", "Braise", 0xb4481c), ("noir", "Noir", 0x0c0c0f)];

impl App {
    fn view_switch(&mut self, ui: &mut Ui) {
        let me = self.me.clone().unwrap_or_else(nil);
        if !b(&me["realOwner"]) { return; }
        let on = b(&me["clientMode"]);
        if btn(if on { "Revenir en mode owner" } else { "Passer en mode client" }).small().enabled(!self.is_busy("view")).show(ui).clicked() { self.switch_view(!on); }
    }
    pub(crate) fn switch_view(&mut self, client: bool) {
        self.post("view", "/api/view", json!({ "mode": if client { "client" } else { "owner" } }), |a, v| if b(&v["ok"]) { a.as_client = v["mode"] == "client"; a.forget(); a.route = Route::page("overview"); a.boot(); });
    }

    pub(super) fn page_account(&mut self, ui: &mut Ui) {
        let me = self.me.clone().unwrap_or_else(nil);
        let owner = b(&me["isOwner"]);
        let name = first(&[&me["globalName"], &me["username"]]);
        card(ui, "", |ui| {
            ui.horizontal(|ui| {
                let (r, _) = ui.allocate_exact_size(Vec2::splat(64.0), Sense::hover());
                let p = ui.painter().clone();
                self.face(&p, r, &s(&me["avatar"]), &name);
                ui.add_space(6.0);
                ui.vertical(|ui| { let k = sk(ui); ui.spacing_mut().item_spacing.y = 2.0; ui.add_space(8.0); text(ui, &name, title(22.0), k.text); hint(ui, format!("@{}, {}", s(&me["username"]), if owner { "Owner" } else if b(&me["clientMode"]) { "Client (mode owner en pause)" } else { "Client" })); });
            });
            ui.add_space(4.0);
            wrap(ui, |ui| {
                self.view_switch(ui);
                if btn("Se déconnecter").small().show(ui).clicked() { self.out.push(Out::Logout); }
                if btn("Déconnecter tous mes appareils").small().danger().show(ui).clicked() {
                    self.confirm("Déconnecter tous tes appareils ?", "Le site et l’appli se ferment partout où tu es connecté, ici compris. À faire si tu penses que quelqu’un d’autre a accès à ton compte.", "Tout déconnecter", true, |a| a.post("logout-all", "/api/logout-all", json!({}), |a, _| a.out.push(Out::Logout)));
                }
            });
        });
        self.facts(ui, &[("Identifiant Discord".into(), s(&me["id"])), ("Rôle".into(), if owner { "Owner : tous les bots".into() } else if !list(&me["team"]).is_empty() { format!("Équipe : {} droit(s)", list(&me["team"]).len()) } else { "Client : ses bots".into() }), ("Connexion".into(), "Via Discord".into())]);
        let p = self.alerts.clone();
        if p.is_object() {
            card(ui, "Alertes sur ton téléphone", |ui| {
                hint(ui, "Le bot t’écrit en message privé sur Discord. Ça marche même quand ton ordinateur est éteint.");
                let (mut down, mut back) = (b(&p["down"]), b(&p["back"]));
                let free = !self.is_busy("alerts");
                if option(ui, &mut down, "Un bot est tombé et ne redémarre pas tout seul", "", free) | option(ui, &mut back, "Il est revenu en ligne", "", free) {
                    self.post("alerts", "/api/alerts", json!({ "down": down, "back": back }), |a, v| { if v["prefs"].is_object() { a.alerts = Rc::new(v["prefs"].clone()); } if s(&v["message"]).is_empty() { a.toast("Alertes enregistrées.", Tone::Ok); } });
                }
                if btn("M’envoyer un essai").small().enabled(!self.is_busy("alert-test")).show(ui).clicked() { self.post("alert-test", "/api/alerts", json!({ "test": true }), |_, _| {}); }
                hint(ui, "Si Discord est ouvert sur ton ordinateur, le téléphone peut rester muet : règle-le dans Discord, Notifications, « Délai d’inactivité ».");
            });
        }
        if owner && !b(&me["clientMode"]) { self.team_card(ui); }
        hint(ui, format!("Pour renouveler un bot : /renewbot sur Discord{}. Ne partage jamais le token d’un bot.", if owner { " ou « Prolonger l’abonnement » sur sa page" } else { "" }));
    }

    fn flip(&mut self, ui: &mut Ui, k: &str, name: &str, sub: &str) { let mut on = self.set.on(k); if option(ui, &mut on, name, sub, true) { self.put(k, json!(on)); } }
    fn choose(&mut self, ui: &mut Ui, k: &str, name: &str, all: &[(String, String)]) {
        let now = s(&self.set.set[k]);
        if let Some(v) = row(ui, name, "", 180.0, |ui| ui.scope(|ui| { ui.set_max_width(175.0); select(ui, k, all, &now, "", name, true) }).inner) { let v = if self.set.set[k].is_i64() { json!(v.parse::<i64>().unwrap_or(100)) } else { json!(v) }; self.put(k, v); }
    }

    pub(super) fn page_app(&mut self, ui: &mut Ui) {
        let two = |l: &[(&str, &str)]| l.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect::<Vec<_>>();
        // Deux colonnes remplies l'une après l'autre : pas de trous entre des cartes de tailles différentes.
        let wide = ui.available_width() > 760.0;
        grid(ui, if wide { 2 } else { 1 }, 330.0, 2, |ui, col| {
            let mine = |k: usize| !wide || k % 2 == col;
            if mine(0) { card(ui, "Fenêtre", |ui| {
                self.flip(ui, "windows", "Ouvrir avec Windows", "L’appli se lance quand tu allumes le PC");
                self.flip(ui, "ranger", "Garder près de l’heure", "Fermer la fenêtre la range au lieu de quitter. Clic droit sur l’icône : tes bots");
                self.flip(ui, "dessus", "Toujours au-dessus", "La fenêtre reste devant les autres");
                self.choose(ui, "ouvrir", "Page d’ouverture", &two(&[("overview", "Accueil"), ("bots", "Bots"), ("servers", "Serveurs"), ("monitor", "Performances"), ("last", "La dernière ouverte")]));
            }); }
            if mine(1) { card(ui, "Apparence", |ui| {
                let now = if self.dark() { "aurore" } else { "clair" };
                if let Some(t) = row(ui, "Thème", "", 180.0, |ui| seg(ui, "thème", &[("aurore", "Aurore"), ("clair", "Clair")], now, false)) { self.put("theme", json!(t)); self.out.push(Out::Dark(t != "clair")); }
                let t = self.set.num("taille");
                let all: Vec<_> = [80, 90, 100, 110, 125, 150, t].iter().collect::<BTreeSet<_>>().into_iter().map(|x| (x.to_string(), format!("{x} %"))).collect();
                self.choose(ui, "taille", "Taille", &all);
                self.flip(ui, "animations", "Animations", "Les pages et les boutons bougent en douceur");
                let lang = if self.set.set["langue"] == "en" { "en" } else { "fr" };
                if let Some(t) = row(ui, "Langue", "", 180.0, |ui| seg(ui, "langue", &[("fr", "Français"), ("en", "English")], lang, false)) { self.put("langue", json!(t)); }
            }); }
            if mine(3) { card(ui, "L’île", |ui| self.isle_card(ui)); }
            if mine(2) { card(ui, "Alertes", |ui| self.flip(ui, "alertes", "Alertes Windows", "Quand un bot tombe ou revient, et 3 jours avant la fin d’un abonnement")); }
            if mine(4) { card(ui, "Statut Discord", |ui| {
                self.flip(ui, "statut", "Montrer que je suis sur le panel", "");
                if self.set.on("statut") { self.flip(ui, "statut_page", "Ce que je fais", "Par exemple « Règle un bot », jamais son nom"); self.flip(ui, "statut_temps", "Depuis combien de temps", ""); self.flip(ui, "statut_bouton", "Bouton « Rejoindre Glow Bots »", ""); }
            }); }
            if mine(5) { card(ui, "Mises à jour", |ui| {
                self.flip(ui, "maj", "Mises à jour automatiques", "L’appli télécharge la nouvelle version et redémarre quand tu ne l’utilises pas");
                let sub = if self.ready.is_empty() { self.look_say.clone() } else { format!("La version {} est prête", self.ready) };
                let new = !self.ready.is_empty();
                if row(ui, &format!("Version {}", crate::VERSION), &sub, 110.0, |ui| btn(if new { "Redémarrer" } else { "Chercher" }).small().name(if new { "Redémarrer pour mettre à jour" } else { "Chercher une mise à jour" }).show(ui).clicked()) { if new { self.install(true); } else { self.look_say = "Je cherche…".into(); self.out.push(Out::Look); } }
                if row(ui, "Quoi de neuf", "Ce qui a changé dans les dernières versions", 70.0, |ui| btn("Voir").small().name("Voir ce qui est nouveau").show(ui).clicked()) { self.news = true; }
            }); }
            if mine(6) { card(ui, "Connexion", |ui| {
                if self.me.is_some() {
                    if row(ui, "Compte Discord", "Oublie la connexion sur ce PC", 130.0, |ui| btn("Se déconnecter").small().show(ui).clicked()) { self.out.push(Out::Logout); }
                    if b(&self.me.clone().unwrap_or_else(nil)["realOwner"]) { row(ui, "Vue client", "Voir le panel comme un client", 180.0, |ui| self.view_switch(ui)); }
                }
                self.address_form(ui);
            }); }
        });
    }

    pub(crate) fn address_form(&mut self, ui: &mut Ui) {
        label(ui, "Adresse du manager");
        ui.horizontal(|ui| {
            let z = btn("Changer").small().size(ui.ctx()).x;
            let r = ui.scope(|ui| { ui.set_max_width(ui.available_width() - z - 8.0); field(ui, "adresse", &mut self.address, Field { hint: "1.2.3.4:3000", name: "Adresse du manager", ..Default::default() }) }).inner;
            if btn("Changer").small().name("Changer l’adresse du manager").show(ui).clicked() || entered(ui, &r) { self.address_say = "Je vérifie…".into(); self.out.push(Out::Panel(self.address.clone())); }
        });
        hint(ui, if self.address_say.is_empty() { "Si elle change, /site sur Discord donne la nouvelle.".to_string() } else { self.address_say.clone() });
    }

    fn isle_card(&mut self, ui: &mut Ui) {
        self.flip(ui, "ile", "Montrer l’île", "L’heure, tes bots, la musique et un minuteur en haut de l’écran");
        if !self.set.on("ile") { return; }
        let k = sk(ui);
        text(ui, "Couleur", strong(14.0), k.text);
        let now = s(&self.set.set["ile_couleur"]);
        wrap(ui, |ui| for (id, name, c) in ISLE {
            let (r, _) = ui.allocate_exact_size(Vec2::splat(36.0), Sense::hover());
            let resp = hit(ui, r, ("couleur", id), &format!("Île : {name}"), now == id).on_hover_text(name);
            let c = rgb((c >> 16) as u8, (c >> 8) as u8, c as u8);
            let h = warmth(ui, &resp);
            ui.painter().circle(r.center(), 14.0 + h, c, egui::Stroke::new(1.0, rgba(255, 255, 255, 0.45)));
            if now == id { ui.painter().circle_stroke(r.center(), 17.0, egui::Stroke::new(2.2, k.accent)); }
            focus(ui.painter(), &resp, r, 18.0);
            if resp.clicked() { self.put("ile_couleur", json!(id)); }
        });
        self.flip(ui, "ile_pochette", "Prendre la couleur de la pochette", "Pendant une musique, l’île prend la couleur de l’album");
        self.choose(ui, "ile_taille", "Taille de l’île", &[("petite".into(), "Petite".into()), ("normale".into(), "Normale".into()), ("grande".into(), "Grande".into())]);
        self.flip(ui, "ile_bluetooth", "Annoncer le Bluetooth", "Quand un casque ou une manette se connecte ou s’en va");
        self.flip(ui, "ile_notifs", "Les notifs des autres applis", "Elles restent sur ton PC");
        if self.set.on("ile_notifs") { self.flip(ui, "ile_texte", "Montrer leur texte", "Sinon, seulement « Nouvelle notif »"); }
    }
}
