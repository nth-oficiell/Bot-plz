//! Le cadre : fond, menu, liste des bots, titre, barre du bas, et tout ce qui passe par-dessus.
use super::{kit::*, *};
use egui::{pos2, vec2, Align2, Color32, Key, Margin, Modifiers, Rect, Sense, Ui, UiBuilder, Vec2};

const GAP: f32 = 12.0;
/// La plus récente en premier. À compléter à chaque version.
const NEWS: [(&str, &[(&str, &str, &str)]); 16] = [
    ("3.7.2", &[
        (ico::SLIDERS, "Beaucoup plus fluide", "L’appli ne redessine que ce qui change, au lieu de toute la fenêtre à chaque mouvement de souris. Elle ne se fige plus quand la souris bouge, et défiler demande deux fois moins de travail."),
    ]),
    ("3.7.1", &[
        (ico::SLIDERS, "Plus rapide", "L’appli garde sa connexion ouverte avec le manager et reçoit des réponses compressées : les pages arrivent plus vite, surtout avec une connexion lente."),
    ]),
    ("3.7.0", &[
        (ico::SLIDERS, "IA de +setupall", "Dans Manager, la partie « IA » règle l’IA qui aide +setupall à reconnaître les salons, et « Vérifier l’IA » dit si elle répond."),
    ]),
    ("3.6.0", &[
        (ico::SLIDERS, "Logo du serveur", "L’icône de la fenêtre, de la barre des tâches et près de l’heure, et le logo en haut à gauche, sont maintenant le logo du serveur Discord."),
    ]),
    ("3.5.2", &[
        (ico::SLIDERS, "Image du statut Discord", "L’appli redemande l’icône du serveur si elle n’est pas encore arrivée."),
    ]),
    ("3.5.1", &[
        (ico::SLIDERS, "Image dans le statut Discord", "Le statut Discord de l’appli montre maintenant l’icône du serveur Glow Bots."),
    ]),
    ("3.5.0", &[
        (ico::SLIDERS, "English", "Réglages de l’appli, Apparence, Langue : l’appli passe en anglais (le même dictionnaire que le site)."),
        (ico::SLIDERS, "Graphique des commandes", "Dans Statistiques d’un serveur (bot Gestion) : les commandes de chaque jour et les plus utilisées."),
    ]),
    ("3.4.0", &[
        (ico::PEN, "Messages plus complets", "Message classique sans container, modèles à réutiliser, et envoi programmé à la date choisie (annulable)."),
        (ico::SLIDERS, "Recherche plus large", "Ctrl K trouve aussi les serveurs et le client de chaque bot."),
        (ico::SLIDERS, "Modules par serveur", "Dans les réglages d’un serveur : coupe l’économie, les mariages, les jeux, le captcha… d’un coup."),
    ]),
    ("3.3.1", &[
        (ico::SLIDERS, "Plus fluide", "Le fond et son flou ne sont plus redessinés à chaque image : l’appli rame beaucoup moins."),
        (ico::SLIDERS, "Clic droit sur l’île", "Il ouvre directement les réglages de l’île."),
        (ico::SLIDERS, "Si l’appli plante", "Une fenêtre montre l’erreur : envoie une capture pour qu’on corrige."),
    ]),
    ("3.3.0", &[
        (ico::PEN, "Créateur de messages", "Nouvelle page Messages : écris un message (titre, texte, couleur, image, bouton), regarde l’aperçu, puis le bot l’envoie dans le salon choisi."),
    ]),
    ("3.2.0", &[
        (ico::CLOCK, "Tickets", "Lis les tickets du support, réponds avec ton nom et ferme-les, sans ouvrir Discord."),
        (ico::USER, "Équipe", "Dans « Mon compte », donne à quelqu’un une partie de tes droits : tickets, erreurs, blacklist…"),
        (ico::BOT, "Partager un bot", "Sur la page d’un bot, un client peut donner l’accès à 5 amis au plus."),
    ]),
    ("3.1.0", &[
        (ico::PICTURE, "Du vrai verre", "Les volets floutent ta bannière, la courbent au bord et brillent dans les coins, comme sur un iPhone. Les menus floutent aussi ce qu’il y a dessous."),
        (ico::STAR, "Bots favoris", "L’étoile sur la ligne d’un bot l’épingle en haut de la liste."),
        (ico::PULSE, "Plus rapide", "L’appli se dessine avec tous les cœurs du PC."),
    ]),
    ("3.0.1", &[
        (ico::STAR, "Rembourser une vente", "Sur la page Ventes, un bouton rembourse une commande : ses bots s’arrêtent et le client est prévenu."),
    ]),
    ("3.0", &[
        (ico::PULSE, "Toute l’appli en Rust", "Plus de moteur web dedans : elle s’ouvre plus vite, prend moins de mémoire, et ne se sert que de l’API du manager."),
        (ico::PICTURE, "Ta bannière en fond", "La bannière du serveur s’affiche derrière l’appli, comme sur le site."),
        (ico::STAR, "L’île prend des couleurs", "Choisis sa couleur, ou laisse-la prendre celle de la pochette pendant une musique."),
        (ico::LIVE, "Bluetooth", "L’île annonce quand un casque ou une manette se connecte ou s’en va."),
    ]),
    ("2.2", &[
        (ico::PULSE, "Nouvelle île", "Passe la souris dessus : la date, tes bots, un minuteur et la musique, avec les commandes."),
    ]),
    ("2.1", &[
        (ico::BOT, "Alertes Windows", "Un bot tombe, il revient, ou son abonnement finit dans 3 jours : une alerte s’affiche. Clique dessus pour ouvrir sa page."),
        (ico::TURN, "Tes bots près de l’heure", "Clic droit sur l’icône Glow Bots : redémarrer un bot ou tous, sans ouvrir la fenêtre."),
    ]),
];

type Page = (&'static str, &'static str, &'static str, Color32);
#[derive(Clone)]
enum Jump { Go(Route), Act(&'static str, i64) }

impl App {
    /// Les pages du menu, par groupe.
    fn groups(&self) -> Vec<(&'static str, Vec<Page>)> {
        let own = self.owner();
        let mut look: Vec<Page> = vec![];
        if own { look.push(("live", "En direct", ico::LIVE, rgb(31, 157, 76))); }
        look.extend([("monitor", "Performances", ico::PULSE, rgb(217, 119, 6)), ("errors", "Erreurs", ico::ERROR, rgb(229, 72, 77)), ("audit", "Historique", ico::CLOCK, rgb(107, 114, 128))]);
        let mut g = vec![("Gérer", vec![("overview", "Accueil", ico::HOME, rgb(123, 97, 255)), ("bots", if own { "Tous les bots" } else { "Mes bots" }, ico::BOT, rgb(47, 125, 246)), ("servers", "Serveurs", ico::SERVER, rgb(26, 156, 140)), ("messages", "Messages", ico::PEN, rgb(88, 101, 242))]), ("Surveiller", look)];
        if own {
            let mut o: Vec<Page> = vec![("sales", "Ventes", ico::SALES, rgb(21, 147, 90)), ("manager", "Manager", ico::CUBE, rgb(154, 75, 220)), ("blacklist", "Blacklist", ico::BLOCK, rgb(75, 85, 99)), ("tickets", "Tickets", ico::CLOCK, rgb(47, 125, 246))];
            if self.me.as_ref().is_some_and(|m| b(&m["files"])) { o.push(("files", "Fichiers", ico::FOLDER, rgb(11, 132, 198))); }
            g.push(("Owner", o));
        } else {
            // Équipe : seulement les pages des droits donnés.
            let mut o: Vec<Page> = vec![];
            if self.can("sales") { o.push(("sales", "Ventes", ico::SALES, rgb(21, 147, 90))); }
            if self.can("blacklist") { o.push(("blacklist", "Blacklist", ico::BLOCK, rgb(75, 85, 99))); }
            if self.can("tickets") { o.push(("tickets", "Tickets", ico::CLOCK, rgb(47, 125, 246))); }
            if !o.is_empty() { g.push(("Équipe", o)); }
        }
        g
    }
    pub(super) fn all_pages(&self) -> Vec<Page> {
        let mut p: Vec<Page> = self.groups().into_iter().flat_map(|g| g.1).collect();
        p.extend([("app", "Réglages de l’appli", ico::SLIDERS, rgb(113, 113, 122)), ("account", "Mon compte", ico::USER, rgb(113, 113, 122))]);
        p
    }

    /// Une image complète de la fenêtre.
    pub fn frame(&mut self, ui: &mut Ui) {
        let ctx = ui.ctx().clone();
        self.time = ctx.input(|i| i.time);
        self.ctx = Some(ctx.clone());
        self.paint_setup(&ctx);
        if self.me.is_some() { self.arrive(); }
        self.tick();
        let r = ui.max_rect();
        let url = s(&self.state["banner"]);
        match self.img(&url, 1360) { Some((t, z)) => paint_banner(ui.painter(), r, t, z), None => paint_back(ui.painter(), r) }
        // Le contour des boutons ne se montre que si on se sert du clavier.
        let keys = ctx.input(|i| {
            if i.key_pressed(Key::Tab) || i.key_pressed(Key::ArrowDown) || i.key_pressed(Key::ArrowUp) { Some(true) } else if i.pointer.any_pressed() { Some(false) } else { None }
        });
        if let Some(v) = keys { ctx.data_mut(|d| d.insert_temp(egui::Id::unique("clavier"), v)); }

        if self.lost.is_some() && self.me.is_none() { self.lost_gate(ui, r) }
        else if self.state.is_null() { self.gate_box(ui, r, false, "Glow Bots", "Connexion au manager…", |_, ui| spinner(ui)); }
        else if self.me.is_none() { self.login_gate(ui, r) }
        else { self.shell(ui, r); self.keys(&ctx); }
        self.overlays(ui);
        // Un relevé attend : on se réveille juste à temps, sinon l'appli dort.
        let next = [Some(self.lost_at + 8.0).filter(|_| self.lost.is_some()), Some(self.due_back).filter(|_| self.back_left > 0)].into_iter().flatten().chain(self.me.is_some().then_some([self.due_all, self.due_fast, self.due_ping]).into_iter().flatten()).fold(f64::INFINITY, f64::min);
        if next.is_finite() { ctx.request_repaint_after_secs((next - self.time).max(0.02) as f32); }
    }
    fn paint_setup(&mut self, ctx: &egui::Context) {
        let dark = self.dark();
        if self.back.is_none() || self.back_for != Some(dark) {
            self.back = Some(ctx.load_texture("fond", backdrop(dark), egui::TextureOptions::LINEAR));
            self.back_for = Some(dark);
        }
        let back = self.back.as_ref().map(|t| t.id()).unwrap_or_default();
        super::lang::set_en(self.set.set["langue"] == "en");
        set_skin(ctx, Skin::new(dark, self.set.on("animations"), back));
    }

    // -------------------------------------------------------------- cadre

    fn shell(&mut self, ui: &mut Ui, r: Rect) {
        let small = r.width() < 1080.0;
        let foot = 30.0;
        let high = r.height() - foot - GAP;
        let side = Rect::from_min_size(r.min + vec2(GAP, GAP), vec2(if small { 66.0 } else { 236.0 }, high));
        inside(ui, side, "menu", |ui| self.sidebar(ui, side, small));
        let mut left = side.right() + GAP;
        if matches!(self.route.view.as_str(), "bots" | "bot") {
            let l = Rect::from_min_size(pos2(left, side.top()), vec2(if small { 250.0 } else { 286.0 }, high));
            inside(ui, l, "liste", |ui| self.bot_list(ui, l));
            left = l.right() + GAP;
        }
        let main = Rect::from_min_max(pos2(left, side.top()), pos2(r.right(), side.bottom()));
        inside(ui, main, "page", |ui| self.main(ui, main));
        let f = Rect::from_min_max(pos2(r.left() + GAP + 6.0, r.bottom() - foot), pos2(r.right() - GAP - 6.0, r.bottom()));
        inside(ui, f, "pied", |ui| self.status(ui, f));
    }

    fn sidebar(&mut self, ui: &mut Ui, r: Rect, small: bool) {
        ui.painter().extend(glass(ui.ctx(), r, 28.0, Glass::Card));
        let k = sk(ui);
        let brand = s(&self.state["brand"]);
        // Le logo du serveur en premier, sinon la photo du bot manager.
        let pic = Some(s(&self.state["serverIcon"])).filter(|u| !u.is_empty()).unwrap_or_else(|| s(&self.state["brandAvatar"]));
        let z = if small { 38.0 } else { 34.0 };
        let q = Rect::from_min_size(r.min + vec2(14.0, 14.0), Vec2::splat(z));
        self.badge(ui.painter(), q, "Manager", &pic, true);
        if !small { put_text(ui.painter(), Rect::from_min_max(pos2(q.right() + 11.0, q.top()), pos2(r.right() - 10.0, q.bottom())), Align2::LEFT_CENTER, &brand, fun(18.0), k.text); }
        let f = Rect::from_min_size(pos2(r.left() + 10.0, q.bottom() + 12.0), vec2(r.width() - 20.0, 36.0));
        let resp = hit(ui, f, "aller", "Aller à… Ctrl K", false).on_hover_text("Ctrl K");
        ui.painter().rect_filled(f, 14.0, mix(k.cell2, k.on, warmth(ui, &resp)));
        if small { icon(ui.painter(), ico::SEARCH, Rect::from_center_size(f.center(), Vec2::splat(17.0)), k.text2, 1.7); }
        else {
            icon(ui.painter(), ico::SEARCH, Rect::from_center_size(pos2(f.left() + 18.0, f.center().y), Vec2::splat(16.0)), k.text2, 1.7);
            put_text(ui.painter(), f.shrink2(vec2(36.0, 0.0)), Align2::LEFT_CENTER, "Aller à…", body(13.5), k.text2);
            put_text(ui.painter(), f.shrink2(vec2(12.0, 0.0)), Align2::RIGHT_CENTER, "Ctrl K", body(11.5), k.muted);
        }
        focus(ui.painter(), &resp, f, 14.0);
        if resp.clicked() { self.palette = Some((String::new(), 0, true)); }

        let foot = 98.0;
        let nav = Rect::from_min_max(pos2(r.left() + 10.0, f.bottom() + 6.0), pos2(r.right() - 10.0, r.bottom() - foot));
        inside(ui, nav, "pages", |ui| {
            egui::ScrollArea::vertical().auto_shrink(false).show(ui, |ui| {
                ui.spacing_mut().item_spacing.y = 2.0;
                for (j, (name, pages)) in self.groups().into_iter().enumerate() {
                    if small { if j > 0 { ui.add_space(4.0); let w = ui.available_width(); let (l, _) = ui.allocate_exact_size(vec2(w, 1.0), Sense::hover()); ui.painter().hline(l.x_range().shrink(8.0), l.top(), egui::Stroke::new(1.0, k.line)); ui.add_space(4.0); } }
                    else { let w = ui.available_width(); let (l, _) = ui.allocate_exact_size(vec2(w, if j > 0 { 28.0 } else { 24.0 }), Sense::hover()); put_text(ui.painter(), l.shrink2(vec2(9.0, 3.0)), Align2::LEFT_BOTTOM, name, strong(11.5), k.muted); }
                    for p in pages { self.nav_row(ui, p, small); }
                }
            });
        });
        let end = Rect::from_min_max(pos2(r.left() + 10.0, nav.bottom() + 4.0), pos2(r.right() - 10.0, r.bottom() - 8.0));
        inside(ui, end, "bas", |ui| {
            ui.spacing_mut().item_spacing.y = 2.0;
            self.nav_row(ui, ("app", "Réglages de l’appli", ico::SLIDERS, rgb(113, 113, 122)), small);
            let me = self.me.clone().unwrap_or_else(nil);
            let name = first(&[&me["globalName"], &me["username"]]);
            let role = if b(&me["isOwner"]) { "Owner" } else if b(&me["clientMode"]) { "Mode client" } else { "Client" };
            let w = ui.available_width();
            let (r, _) = ui.allocate_exact_size(vec2(w, 46.0), Sense::hover());
            let on = self.route.view == "account";
            let resp = hit(ui, r, "compte", &format!("Mon compte : {name}"), on);
            let h = warmth(ui, &resp);
            if on { ui.painter().extend(glass(ui.ctx(), r, 16.0, Glass::On)); } else if h > 0.0 { ui.painter().rect_filled(r, 16.0, fade(k.hover, h)); }
            let f = Rect::from_center_size(pos2(if small { r.center().x } else { r.left() + 24.0 }, r.center().y), Vec2::splat(32.0));
            let p = ui.painter().clone();
            self.face(&p, f, &s(&me["avatar"]), &name);
            if !small {
                let t = Rect::from_min_max(pos2(f.right() + 10.0, r.top() + 5.0), pos2(r.right() - 6.0, r.bottom() - 5.0));
                put_text(&p, Rect::from_min_size(t.min, vec2(t.width(), 18.0)), Align2::LEFT_CENTER, &name, strong(13.5), k.text);
                put_text(&p, Rect::from_min_size(t.min + vec2(0.0, 18.0), vec2(t.width(), 17.0)), Align2::LEFT_CENTER, role, body(12.0), k.muted);
            }
            focus(&p, &resp, r, 16.0);
            if resp.clicked() { self.go(Route::page("account")); }
        });
    }
    fn nav_row(&mut self, ui: &mut Ui, (id, name, ic, c): Page, small: bool) {
        let k = sk(ui);
        let w = ui.available_width();
        let (r, _) = ui.allocate_exact_size(vec2(w, 36.0), Sense::hover());
        let on = self.route.view == id || id == "bots" && self.route.view == "bot";
        let mut resp = hit(ui, r, ("page", id), name, on);
        if small { resp = resp.on_hover_text(name); }
        let h = warmth(ui, &resp);
        if on { ui.painter().extend(glass(ui.ctx(), r, 14.0, Glass::On)); } else if h > 0.0 { ui.painter().rect_filled(r, 14.0, fade(k.hover, h)); }
        let t = Rect::from_center_size(pos2(if small { r.center().x } else { r.left() + 21.0 }, r.center().y), Vec2::splat(25.0));
        tile(ui.painter(), ic, t, c);
        if !small { put_text(ui.painter(), Rect::from_min_max(pos2(t.right() + 10.0, r.top()), pos2(r.right() - 6.0, r.bottom())), Align2::LEFT_CENTER, name, if on { strong(14.0) } else { body(14.0) }, k.text); }
        focus(ui.painter(), &resp, r, 14.0);
        if resp.clicked() { self.go(Route::page(id)); }
    }

    fn shown_bots(&self) -> Vec<Value> {
        let mut all: Vec<Value> = self.bots.iter().filter(|x| match (self.filter.as_str(), x["state"].as_str().unwrap_or("")) {
            ("online", s) => matches!(s, "online" | "starting"),
            ("stopped", s) => matches!(s, "stopped" | "offline" | "no_token"),
            ("expired", s) => matches!(s, "expired" | "suspended" | "retired"),
            _ => true,
        } && has(&self.find_bot, &[&x["name"], &x["product"], &x["id"], &x["tag"], &x["owner"]["username"], &x["owner"]["id"]])).cloned().collect();
        // Les favoris d'abord, sans toucher à l'ordre du reste.
        all.sort_by_key(|x| !self.set.is_fav(i(&x["id"])));
        all
    }
    fn bot_list(&mut self, ui: &mut Ui, r: Rect) {
        ui.painter().extend(glass(ui.ctx(), r, 28.0, Glass::Card));
        let k = sk(ui);
        let all = self.shown_bots();
        inside(ui, r.shrink(12.0), "bots", |ui| {
            field(ui, "chercher-bot", &mut self.find_bot, Field { hint: "Chercher un bot", icon: Some(ico::SEARCH), ..Default::default() });
            if let Some(f) = seg(ui, "filtre", &[("all", "Tous"), ("online", "En ligne"), ("stopped", "Arrêtés"), ("expired", "Finis")], &self.filter.clone(), true) { self.filter = f; }
            if all.is_empty() { hint(ui, if self.overview.is_null() { "Chargement…" } else { "Aucun bot ici." }); return; }
            egui::ScrollArea::vertical().auto_shrink(false).show_rows(ui, 52.0, all.len(), |ui, rows| {
                for b_ in &all[rows] { self.bot_row(ui, b_, &k); }
            });
        });
    }
    fn bot_row(&mut self, ui: &mut Ui, x: &Value, k: &Skin) {
        let id = i(&x["id"]);
        let w = ui.available_width();
        let (r, _) = ui.allocate_exact_size(vec2(w, 52.0), Sense::hover());
        let on = self.route.view == "bot" && self.route.id == id;
        let (say, tone) = state_of(x);
        let fav = self.set.is_fav(id);
        let resp = hit(ui, r, ("bot", id), &format!("{}, {say}{}", name_of(x), if fav { ", favori" } else { "" }), on);
        let h = warmth(ui, &resp);
        if on { ui.painter().extend(glass(ui.ctx(), r, 18.0, Glass::On)); } else if h > 0.0 { ui.painter().rect_filled(r, 18.0, fade(k.hover, h)); }
        self.badge(ui.painter(), Rect::from_min_size(r.min + vec2(8.0, 7.0), Vec2::splat(38.0)), &s(&x["product"]), &s(&x["avatar"]), awake(x));
        let left = if b(&x["expired"]) { ", expiré".into() } else if x["remainingMs"].is_number() { format!(", {}", remaining(i(&x["remainingMs"]))) } else { String::new() };
        let t = Rect::from_min_max(pos2(r.left() + 56.0, r.top() + 7.0), pos2(r.right() - 48.0, r.bottom()));
        put_text(ui.painter(), Rect::from_min_size(t.min, vec2(t.width(), 20.0)), Align2::LEFT_CENTER, &name_of(x), strong(14.0), k.text);
        put_text(ui.painter(), Rect::from_min_size(t.min + vec2(0.0, 19.0), vec2(t.width(), 18.0)), Align2::LEFT_CENTER, &format!("{}{left}", s(&x["product"])), body(12.0), k.muted);
        let c = pos2(r.right() - 15.0, r.center().y);
        // Un rond plein quand il tourne, un anneau sinon : la couleur n'est pas seule à le dire.
        if awake(x) { ui.painter().circle_filled(c, 4.5, tone.color(k)); } else { ui.painter().circle_stroke(c, 4.0, egui::Stroke::new(1.8, tone.color(k))); }
        focus(ui.painter(), &resp, r, 18.0);
        // L'étoile : toujours là pour un favori, sinon quand la souris passe sur la ligne.
        let q = Rect::from_center_size(pos2(r.right() - 36.0, r.center().y), Vec2::splat(24.0));
        if fav || resp.contains_pointer() || on {
            let say = if fav { "Retirer des favoris" } else { "Épingler en favori" };
            let star = hit(ui, q, ("favori", id), say, fav).on_hover_text(say);
            icon(ui.painter(), ico::STAR, q.shrink(4.0), if fav { k.warn } else if star.hovered() { k.text } else { k.muted }, if fav { 2.6 } else { 1.6 });
            focus(ui.painter(), &star, q, 12.0);
            if star.clicked() { let l = self.set.flip_fav(id); self.put("favoris", l); }
        }
        if resp.clicked() { let tab = if self.route.view == "bot" { self.route.tab.clone() } else { "apercu".into() }; self.go(Route::bot(id, &tab)); }
        egui::Popup::context_menu(&resp).frame(egui::Frame::NONE).width(216.0).show(|ui| { ui.set_width(216.0); float_box(ui, 20.0, 8.0, |ui| {
            ui.spacing_mut().item_spacing.y = 2.0;
            let can = !blocked(x);
            if awake(x) {
                if menu_row(ui, "Redémarrer", Some(ico::TURN), false, can, false).clicked() { self.act("restart", id); }
                if menu_row(ui, "Arrêter", Some(ico::STOP), false, true, false).clicked() { self.act("stop", id); }
            } else if menu_row(ui, "Démarrer", Some(ico::PLAY), false, can, false).clicked() { self.act("start", id); }
            if menu_row(ui, if fav { "Retirer des favoris" } else { "Épingler en favori" }, Some(ico::STAR), false, true, false).clicked() { let l = self.set.flip_fav(id); self.put("favoris", l); }
            ui.add_space(3.0);
            let mut go = vec![("apercu", "Aperçu"), ("reglages", "Réglages"), ("config", "Configuration"), ("perf", "Performances"), ("erreurs", "Erreurs")];
            if self.owner() && !off_limits(&s(&x["product"])) { go.push(("debug", "Débogage")); }
            for (t, l) in go { if menu_row(ui, l, None, false, true, false).clicked() { self.go(Route::bot(id, t)); } }
        }); });
    }

    fn status(&mut self, ui: &mut Ui, r: Rect) {
        ui.painter();
        ui.set_height(r.height());
        ui.horizontal_centered(|ui| {
            ui.spacing_mut().item_spacing.x = 16.0;
            let k = sk(ui);
            let lost = self.ping == Some(None);
            let (q, _) = ui.allocate_exact_size(vec2(8.0, 8.0), Sense::hover());
            ui.painter().circle_filled(q.center(), 4.0, if lost { k.bad } else { k.ok });
            ui.add_space(-8.0);
            line(ui, if lost { "Manager injoignable" } else { "Relié au manager" }, body(12.0), if lost { k.bad } else { k.text2 });
            if let Some(Some(ms)) = self.ping { line(ui, format!("{ms} ms"), body(12.0), k.text2); }
            let o = &self.overview["bots"];
            if o["total"].is_number() { line(ui, format!("{} sur {} bots en ligne", dec(n(&o["online"]), 0), num(&o["total"])), body(12.0), k.text2); }
            right(ui, |ui| {
                line(ui, format!("Version {}", crate::VERSION), body(12.0), k.text2);
                let z = sized(ui.ctx(), "Actualiser", strong(12.0));
                let (q, _) = ui.allocate_exact_size(vec2(z.x + 12.0, 24.0), Sense::hover());
                let resp = hit(ui, q, "actualiser", "Actualiser", false);
                put_text(ui.painter(), q, Align2::CENTER_CENTER, "Actualiser", strong(12.0), if resp.hovered() { k.text } else { k.accent });
                focus(ui.painter(), &resp, q, 8.0);
                if resp.clicked() { self.refresh(); }
            });
        });
    }

    fn main(&mut self, ui: &mut Ui, r: Rect) {
        let save = !self.draft.is_empty();
        let mut area = r;
        if save { area.max.y -= 64.0; }
        inside(ui, area, "défile", |ui| {
            let id = egui::Id::unique(("page", self.route.view.as_str(), self.route.id, self.route.tab.as_str(), self.route.path.as_str()));
            let mut scroll = egui::ScrollArea::vertical().id_salt(id).auto_shrink(false);
            if std::mem::take(&mut self.top) { scroll = scroll.vertical_scroll_offset(0.0); }
            scroll.show(ui, |ui| {
                let moving = sk(ui).moving;
                let t = if moving { ((self.time - self.entered) / 0.28).clamp(0.0, 1.0) as f32 } else { 1.0 };
                let ease = 1.0 - (1.0 - t).powi(3);
                if t < 1.0 { ui.ctx().request_repaint(); }
                egui::Frame::NONE.inner_margin(Margin { left: 4, right: 20, top: 4, bottom: 18 }).show(ui, |ui| {
                    ui.set_width(ui.available_width().min(1240.0));
                    ui.spacing_mut().item_spacing.y = 10.0;
                    self.strips(ui);
                    self.head(ui);
                    if t < 1.0 { ui.set_opacity(ease); ui.add_space((1.0 - ease) * 12.0); }
                    self.draw_page(ui);
                });
            });
        });
        if save {
            let q = Rect::from_min_max(pos2(r.left() + 4.0, r.bottom() - 56.0), pos2(r.right() - 20.0, r.bottom()));
            ui.painter().extend(glass(ui.ctx(), q, 28.0, Glass::Float));
            inside(ui, q.shrink2(vec2(18.0, 0.0)), "enregistrer", |ui| { ui.set_height(q.height()); ui.horizontal_centered(|ui| {
                let k = sk(ui);
                let c = self.draft.len() as i64;
                line(ui, if c > 1 { format!("{c} changements pas enregistrés") } else { "1 changement pas enregistré".into() }, strong(14.0), k.text);
                right(ui, |ui| {
                    if btn("Enregistrer").small().primary().enabled(!self.is_busy("cfg")).show(ui).clicked() { self.save_cfg(|_| {}); }
                    if btn("Annuler").small().ghost().show(ui).clicked() { self.drop_draft(); }
                });
            }); });
        }
    }
    fn strips(&mut self, ui: &mut Ui) {
        if self.me.as_ref().is_some_and(|m| b(&m["clientMode"])) && strip(ui, "Mode client : tu vois seulement tes bots, avec les droits d’un client.", "Revenir en mode owner") { self.switch_view(false); }
        if self.back_left > 0 { boxed(ui, Glass::Card, 20.0, 14.0, |ui| ui.horizontal(|ui| { spinner(ui); let k = sk(ui); text(ui, "Le manager redémarre. L’appli attend qu’il réponde.", strong(14.0), k.text); })); }
        if !self.ready.is_empty() {
            let t = format!("La version {} est prête.{}", self.ready, if self.set.on("maj") { " Elle s’installe toute seule quand tu n’utilises plus l’appli." } else { "" });
            if strip(ui, &t, "Redémarrer maintenant") { self.install(true); }
        }
    }
    fn head(&mut self, ui: &mut Ui) {
        let v = self.route.view.clone();
        if v == "bot" || v == "bots" { return; }
        let name = self.all_pages().iter().find(|p| p.0 == v).map(|p| p.1).unwrap_or("Accueil");
        let find = matches!(v.as_str(), "servers" | "errors" | "blacklist" | "audit" | "files");
        ui.horizontal(|ui| {
            ui.set_min_height(44.0);
            let k = sk(ui);
            let r = line(ui, name, title(30.0), k.text);
            r.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Label, true, name));
            if find { right(ui, |ui| { ui.set_max_width(260.0f32.min(ui.available_width())); field(ui, "recherche", &mut self.find, Field { hint: "Rechercher", icon: Some(ico::SEARCH), ..Default::default() }); }); }
        });
    }

    // -------------------------------------------------------------- sans connexion

    fn gate_box(&mut self, ui: &mut Ui, r: Rect, sad: bool, head: &str, sub: &str, add: impl FnOnce(&mut App, &mut Ui)) {
        let w = 430.0f32.min(r.width() - 40.0);
        let id = egui::Id::unique("porte");
        // La hauteur de l'image d'avant sert à centrer.
        let h = ui.ctx().data(|d| d.get_temp::<f32>(id)).unwrap_or(420.0);
        let q = Rect::from_min_size(pos2(r.center().x - w / 2.0, (r.center().y - h / 2.0).max(16.0)), vec2(w, h));
        let k = sk(ui);
        inside(ui, q, "porte", |ui| {
            let z = boxed(ui, Glass::Card, 34.0, 30.0, |ui| ui.vertical_centered(|ui| {
                ui.spacing_mut().item_spacing.y = 12.0;
                let (f, _) = ui.allocate_exact_size(Vec2::splat(116.0), Sense::hover());
                let float = if k.moving { ui.ctx().request_repaint_after_secs(0.033); (self.time as f32 * 1.7).sin() * 4.0 } else { 0.0 };
                robot_face(ui.painter(), f.translate(vec2(0.0, float)), rgb(123, 97, 255), !sad);
                ui.add(egui::Label::new(egui::RichText::new(super::lang::tr(head).into_owned()).font(title(25.0)).color(k.text)).wrap());
                ui.add(egui::Label::new(egui::RichText::new(super::lang::tr(sub).into_owned()).font(body(14.5)).color(k.text2)).wrap());
                ui.add_space(4.0);
                add(self, ui);
            })).response.rect.height();
            if (z - h).abs() > 0.5 { ui.ctx().data_mut(|d| d.insert_temp(id, z)); ui.ctx().request_repaint(); }
        });
    }
    fn login_gate(&mut self, ui: &mut Ui, r: Rect) {
        if i(&self.state["app"]) == 0 { return self.gate_box(ui, r, true, "Le manager doit être mis à jour", "Lance /sync sur Discord, redémarre le manager, puis réessaie.", |a, ui| if btn("Réessayer").primary().show(ui).clicked() { a.boot(); }); }
        if !b(&self.state["configured"]) { return self.gate_box(ui, r, true, "Le manager démarre", "Il n’est pas encore relié à Discord.", |a, ui| if btn("Réessayer").primary().show(ui).clicked() { a.boot(); }); }
        let (h, t, l) = if self.gate { ("Continue dans ton navigateur", "Clique sur « Autoriser » dans la page Discord qui vient de s’ouvrir. L’appli s’ouvrira toute seule.", "Rouvrir la page Discord") } else { ("Glow Bots", "Connecte-toi avec Discord pour gérer tes bots.", "Se connecter avec Discord") };
        self.gate_box(ui, r, false, h, t, |a, ui| {
            let k = sk(ui);
            if !a.gate_error.is_empty() { text(ui, a.gate_error.clone(), body(13.5), k.bad); }
            if btn(l).primary().show(ui).clicked() { a.gate = true; a.gate_error.clear(); a.out.push(Out::Login); }
        });
    }
    fn lost_gate(&mut self, ui: &mut Ui, r: Rect) {
        let t = self.lost.clone().unwrap_or_default();
        self.gate_box(ui, r, true, "Le manager ne répond pas", &t, |a, ui| {
            if btn("Réessayer").primary().enabled(!a.booting).show(ui).clicked() { a.boot(); }
            ui.add_space(8.0);
            ui.with_layout(egui::Layout::top_down(egui::Align::Min), |ui| a.address_form(ui));
        });
    }

    // -------------------------------------------------------------- clavier

    fn keys(&mut self, ctx: &egui::Context) {
        let over = self.confirm.is_some() || self.ask != Ask::None || self.news || self.updating;
        if ctx.input_mut(|i| i.consume_key(Modifiers::CTRL, Key::K)) && !over { self.palette = if self.palette.is_some() { None } else { Some((String::new(), 0, true)) }; }
        if over || self.palette.is_some() { return; }
        if ctx.input_mut(|i| i.consume_key(Modifiers::CTRL, Key::S)) { if self.route.view == "files" { self.save_open(); } else if !self.draft.is_empty() { self.save_cfg(|_| {}); } }
        if ctx.input_mut(|i| i.consume_key(Modifiers::NONE, Key::F5)) || ctx.input_mut(|i| i.consume_key(Modifiers::CTRL, Key::R)) { self.refresh(); }
        const N: [Key; 9] = [Key::Num1, Key::Num2, Key::Num3, Key::Num4, Key::Num5, Key::Num6, Key::Num7, Key::Num8, Key::Num9];
        for (j, k) in N.iter().enumerate() { if ctx.input_mut(|i| i.consume_key(Modifiers::CTRL, *k)) { if let Some(p) = self.all_pages().get(j) { self.go(Route::page(p.0)); } } }
    }
    fn choices(&self, q: &str) -> Vec<(String, String, Option<Page>, Value, Jump)> {
        let mut all: Vec<(String, String, Option<Page>, Value, Jump)> = self.all_pages().into_iter().map(|p| (p.1.to_string(), "Page".into(), Some(p), Value::Null, Jump::Go(Route::page(p.0)))).collect();
        let words: Vec<String> = plain(q).split_whitespace().map(String::from).collect();
        for x in self.bots.iter() {
            let (id, name) = (i(&x["id"]), name_of(x));
            let o = s(&x["owner"]["username"]);
            all.push((name.clone(), if o.is_empty() { format!("{}, n°{id}", s(&x["product"])) } else { format!("{}, n°{id}, {o}", s(&x["product"])) }, None, x.clone(), Jump::Go(Route::bot(id, "apercu"))));
            if words.is_empty() { continue; }
            let no = format!("n°{id}");
            all.push((format!("Régler {name}"), no.clone(), None, x.clone(), Jump::Go(Route::bot(id, "reglages"))));
            if awake(x) { all.push((format!("Arrêter {name}"), no.clone(), None, x.clone(), Jump::Act("stop", id))); }
            if !blocked(x) { let on = awake(x); all.push((format!("{} {name}", if on { "Redémarrer" } else { "Démarrer" }), no, None, x.clone(), Jump::Act(if on { "restart" } else { "start" }, id))); }
        }
        // Les serveurs aussi, comme la recherche du site.
        if !words.is_empty() { for g in list(&self.servers["servers"]).iter() {
            let bots: Vec<String> = list(&g["bots"]).iter().map(|b| if b.is_object() { s(&b["name"]) } else { s(b) }).filter(|n| !n.is_empty()).collect();
            all.push((s(&g["name"]), if bots.is_empty() { "Serveur".into() } else { format!("Serveur, {}", bots.join(", ")) }, None, Value::Null, Jump::Go(Route::page("servers"))));
        } }
        all.retain(|x| { let t = plain(&format!("{} {}", x.0, x.1)); words.iter().all(|w| t.contains(w.as_str())) });
        if let Some(w) = words.first() { all.sort_by_key(|x| !plain(&x.0).starts_with(w.as_str())); }
        all.truncate(9);
        all
    }

    // -------------------------------------------------------------- par-dessus

    fn overlays(&mut self, ui: &mut Ui) {
        let ctx = ui.ctx().clone();
        if self.updating {
            dialog(&ctx, "maj", 380.0, |ui| { ui.vertical_centered(|ui| { let k = sk(ui); spinner(ui); text(ui, "Mise à jour…", title(20.0), k.text); hint(ui, "L’appli se ferme et revient toute seule dans quelques secondes."); }); });
        } else if let Some(c) = self.confirm.take() {
            let mut pick = None;
            let shut = dialog(&ctx, "confirmer", 420.0, |ui| {
                let k = sk(ui);
                text(ui, &c.title, title(20.0), k.text);
                text(ui, &c.text, body(14.5), k.text2);
                ui.add_space(8.0);
                right(ui, |ui| {
                    let yes = if c.danger { btn(&c.label).danger() } else { btn(&c.label).primary() }.show(ui);
                    if yes.clicked() { pick = Some(true); }
                    if btn("Annuler").ghost().show(ui).clicked() { pick = Some(false); }
                });
            });
            match pick { Some(true) => (c.run)(self), Some(false) => self.leave = None, None if shut => self.leave = None, None => self.confirm = Some(c) }
        } else if self.ask != Ask::None { self.ask_box(&ctx) }
        else if self.palette.is_some() { self.palette_box(&ctx) }
        else if self.news {
            let shut = dialog(&ctx, "nouveau", 520.0, |ui| {
                let k = sk(ui);
                text(ui, format!("Quoi de neuf dans Glow Bots {}", NEWS[0].0), title(22.0), k.text);
                egui::ScrollArea::vertical().max_height((ui.ctx().content_rect().height() - 230.0).max(160.0)).show(ui, |ui| for (j, (v, all)) in NEWS.iter().enumerate() {
                    if j > 0 { ui.add_space(6.0); text(ui, format!("Version {v}"), strong(13.0), k.muted); }
                    for (ic, h, t) in all.iter() { ui.horizontal_top(|ui| {
                        let (r, _) = ui.allocate_exact_size(Vec2::splat(34.0), Sense::hover());
                        tile(ui.painter(), ic, r, rgb(123, 97, 255));
                        ui.add_space(4.0);
                        ui.vertical(|ui| { ui.spacing_mut().item_spacing.y = 2.0; text(ui, *h, strong(14.5), k.text); hint(ui, *t); });
                    }); }
                });
                ui.add_space(6.0);
                if right(ui, |ui| btn("C’est parti").primary().show(ui).clicked()) { self.news = false; }
            });
            if shut { self.news = false; }
        }
        self.toast_box(&ctx);
    }
    fn ask_box(&mut self, ctx: &egui::Context) {
        let ask = self.ask.clone();
        let (head, lab, ok, secret) = match &ask {
            Ask::Token => ("Changer le token".to_string(), "Nouveau token du bot", "Enregistrer", true),
            Ask::New => ("Nouveau fichier".into(), "Nom, avec le dossier", "Créer", false),
            Ask::Rename(p) => (format!("Renommer {}", pages::files::leaf(p)), "Nom, avec le dossier", "Renommer", false),
            Ask::Copy(p) => (format!("Copier {}", pages::files::leaf(p)), "Nom, avec le dossier", "Copier", false),
            _ => (format!("Déplacer {} élément{}", self.picked.len(), if self.picked.len() > 1 { "s" } else { "" }), "Dossier d’arrivée (vide : tout en haut)", "Déplacer", false),
        };
        let mut pick = None;
        let shut = dialog(ctx, "demander", 440.0, |ui| {
            let k = sk(ui);
            text(ui, &head, title(20.0), k.text);
            if ask == Ask::Token { hint(ui, "Colle le token depuis le portail développeur de Discord. Il part directement au manager et l’appli ne le garde pas."); }
            label(ui, lab);
            let f = field(ui, "réponse", &mut self.ask_text, Field { name: lab, secret, max: 300, ..Default::default() });
            if std::mem::take(&mut self.ask_new) { f.request_focus(); }
            if ask == Ask::Move {
                let all: Vec<_> = self.folders().into_iter().map(|d| (d.clone(), d)).collect();
                if let Some(d) = select(ui, "dossiers", &all, &self.ask_text.clone(), "Choisir un dossier", "Dossier", true) { self.ask_text = d; }
            }
            if !secret { hint(ui, "Un « / » dans le nom crée un dossier."); }
            let ready = ask == Ask::Move || !self.ask_text.trim().is_empty();
            let enter = f.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter));
            ui.add_space(6.0);
            right(ui, |ui| {
                if btn(ok).primary().enabled(ready).show(ui).clicked() || enter && ready { pick = Some(true); }
                if btn("Annuler").ghost().show(ui).clicked() { pick = Some(false); }
            });
        });
        match pick {
            Some(true) if ask == Ask::Token => {
                let id = self.route.id;
                let t = std::mem::take(&mut self.ask_text);
                self.ask = Ask::None;
                self.post("token", format!("/api/bots/{id}/token"), json!({ "token": t.trim() }), move |a, _| a.after_act(id));
            }
            Some(true) => self.name_given(),
            Some(false) => { self.ask = Ask::None; self.ask_text.clear(); }
            None if shut => { self.ask = Ask::None; self.ask_text.clear(); }
            None => {}
        }
    }
    fn palette_box(&mut self, ctx: &egui::Context) {
        let Some((mut q, mut at, new)) = self.palette.take() else { return };
        let found = self.choices(&q);
        at = at.min(found.len().saturating_sub(1));
        let len = found.len().max(1);
        let mut run = None;
        if ctx.input_mut(|i| i.consume_key(Modifiers::NONE, Key::ArrowDown)) { at = (at + 1) % len; }
        if ctx.input_mut(|i| i.consume_key(Modifiers::NONE, Key::ArrowUp)) { at = (at + len - 1) % len; }
        if ctx.input_mut(|i| i.consume_key(Modifiers::NONE, Key::Enter)) { run = Some(at); }
        let shut = dialog(ctx, "aller", 520.0, |ui| {
            ui.spacing_mut().item_spacing.y = 4.0;
            let f = field(ui, "où", &mut q, Field { hint: "Une page, un bot, « démarrer… »", name: "Aller à", icon: Some(ico::SEARCH), ..Default::default() });
            if new { f.request_focus(); }
            if f.changed() { at = 0; }
            ui.add_space(4.0);
            let k = sk(ui);
            if found.is_empty() { hint(ui, "Rien trouvé."); }
            for (j, (name, sub, page, bot, _)) in found.iter().enumerate() {
                let w = ui.available_width();
                let (r, _) = ui.allocate_exact_size(vec2(w, 40.0), Sense::hover());
                let resp = hit(ui, r, ("trouvé", j), name, j == at);
                if resp.hovered() && ui.input(|i| i.pointer.delta() != Vec2::ZERO) { at = j; }
                if j == at { ui.painter().rect_filled(r, 14.0, k.on); }
                let q = Rect::from_min_size(r.min + vec2(8.0, 6.0), Vec2::splat(28.0));
                match page { Some(p) => tile(ui.painter(), p.2, q, p.3), None => self.badge(ui.painter(), q, &s(&bot["product"]), &s(&bot["avatar"]), awake(bot)) }
                let z = sized(ui.ctx(), sub, body(12.5)).x;
                put_text(ui.painter(), Rect::from_min_max(pos2(q.right() + 11.0, r.top()), pos2(r.right() - z - 22.0, r.bottom())), Align2::LEFT_CENTER, name, strong(14.0), k.text);
                put_text(ui.painter(), r.shrink2(vec2(12.0, 0.0)), Align2::RIGHT_CENTER, sub, body(12.5), k.muted);
                if resp.clicked() { run = Some(j); }
            }
        });
        if let Some(x) = run.and_then(|j| found.get(j)) { match x.4.clone() { Jump::Go(r) => self.go(r), Jump::Act(a, id) => self.act(a, id) } return; }
        if !shut { self.palette = Some((q, at, false)); }
    }
    fn toast_box(&mut self, ctx: &egui::Context) {
        let t = self.time;
        self.toasts.retain(|x| t - x.at < if x.undo.is_some() { 12.0 } else if x.tone == Tone::Bad { 8.0 } else { 4.5 });
        if self.toasts.is_empty() { return; }
        ctx.request_repaint_after_secs(0.25);
        let mut undo = None;
        let mut close = None;
        egui::Area::new(egui::Id::unique("messages")).order(egui::Order::Tooltip).anchor(Align2::RIGHT_BOTTOM, vec2(-20.0, -44.0)).show(ctx, |ui| {
            ui.set_width(340.0);
            let k = sk(ui);
            for (j, x) in self.toasts.iter().enumerate() {
                let a = if k.moving { ((t - x.at) / 0.2).clamp(0.0, 1.0) as f32 } else { 1.0 };
                if a < 1.0 { ctx.request_repaint(); }
                ui.scope(|ui| { ui.set_opacity(a.max(0.02)); float_box(ui, 22.0, 13.0, |ui| ui.horizontal(|ui| {
                    let (r, _) = ui.allocate_exact_size(Vec2::splat(20.0), Sense::hover());
                    icon(ui.painter(), match x.tone { Tone::Ok => ico::CHECK, Tone::Bad => ico::ERROR, _ => ico::CLOCK }, r, x.tone.color(&k), 2.0);
                    let room = if x.undo.is_some() { 124.0 } else { 34.0 };
                    ui.vertical(|ui| { ui.set_width(ui.available_width() - room); text(ui, &x.text, body(13.5), k.text); });
                    if let Some(sha) = &x.undo { if btn("Annuler").small().show(ui).clicked() { undo = Some(sha.clone()); } }
                    let (q, _) = ui.allocate_exact_size(Vec2::splat(24.0), Sense::hover());
                    let resp = hit(ui, q, ("fermer", j), "Fermer le message", false);
                    icon(ui.painter(), ico::CLOSE, q.shrink(5.0), if resp.hovered() { k.text } else { k.muted }, 1.8);
                    if resp.clicked() { close = Some(j); }
                })); });
            }
        });
        if let Some(j) = close { self.toasts.remove(j); }
        if let Some(u) = undo { self.toasts.clear(); self.undo_files(u); }
    }
}

fn inside<R>(ui: &mut Ui, r: Rect, id: &str, add: impl FnOnce(&mut Ui) -> R) -> R { ui.scope_builder(UiBuilder::new().max_rect(r).id_salt(id).layout(egui::Layout::top_down(egui::Align::Min)), add).inner }
fn strip(ui: &mut Ui, t: &str, b: &str) -> bool {
    boxed(ui, Glass::Card, 20.0, Margin::symmetric(16, 10), |ui| ui.horizontal(|ui| {
        let k = sk(ui);
        let z = btn(b).small().size(ui.ctx()).x;
        ui.vertical(|ui| { ui.set_width(ui.available_width() - z - 10.0); text(ui, t, strong(13.5), k.text); });
        right(ui, |ui| btn(b).small().primary().show(ui).clicked())
    }).inner).inner
}
/// Une fenêtre de verre au milieu. Vrai : on veut la fermer (Échap, ou un clic à côté).
fn dialog(ctx: &egui::Context, id: &str, w: f32, add: impl FnOnce(&mut Ui)) -> bool {
    let k = skin(ctx);
    let w = w.min(ctx.content_rect().width() - 40.0);
    egui::Modal::new(egui::Id::unique(id)).frame(egui::Frame::NONE).backdrop_color(if k.dark { rgba(6, 4, 24, 0.46) } else { rgba(60, 50, 110, 0.26) })
        .show(ctx, |ui| { ui.set_width(w); float_box(ui, 30.0, 22.0, |ui| { ui.spacing_mut().item_spacing.y = 10.0; add(ui) }) }).should_close()
}
