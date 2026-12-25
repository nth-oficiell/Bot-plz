//! Les fichiers du dépôt GitHub, à travers le manager.
use super::{bot::entered, *};

/// Une fausse adresse, à la place d'un chemin.
const CHANGES: &str = "@changements";
const MAX: usize = 6 * 1024 * 1024;

pub(crate) fn parent(p: &str) -> &str { p.rsplit_once('/').map(|x| x.0).unwrap_or("") }
pub(crate) fn leaf(p: &str) -> &str { p.rsplit('/').next().unwrap_or(p) }
fn is_image(p: &str) -> bool { let p = p.to_lowercase(); [".png", ".jpg", ".jpeg", ".gif", ".webp"].iter().any(|x| p.ends_with(x)) }
/// « photo.png » devient « photo-copie.png ».
fn copy_name(p: &str) -> String {
    match leaf(p).rfind('.') { Some(k) if k > 0 => { let cut = p.len() - leaf(p).len() + k; format!("{}-copie{}", &p[..cut], &p[cut..]) } _ => format!("{p}-copie") }
}
/// Les dossiers et les fichiers juste dans `base` : (chemin, nombre de fichiers si c'est un dossier, taille).
fn inside(files: &[Value], base: &str) -> Vec<(String, usize, f64)> {
    let base = if base.is_empty() { String::new() } else { format!("{base}/") };
    let (mut dirs, mut out) = (std::collections::BTreeMap::<String, usize>::new(), vec![]);
    for f in files {
        let p = f["path"].as_str().unwrap_or("");
        let Some(rest) = p.strip_prefix(&base) else { continue };
        match rest.split_once('/') { Some((d, _)) => *dirs.entry(format!("{base}{d}")).or_default() += 1, None => out.push((p.to_string(), 0, n(&f["size"]))) }
    }
    let key = |p: &str| plain(leaf(p));
    out.sort_by_key(|x| key(&x.0));
    let mut all: Vec<_> = dirs.into_iter().map(|(d, k)| (d, k, 0.0)).collect();
    all.sort_by_key(|x| key(&x.0));
    all.extend(out);
    all
}

impl App {
    fn repo_files(&self) -> &[Value] { list(&self.repo["files"]) }
    fn is_file(&self, p: &str) -> bool { self.repo_files().iter().any(|f| f["path"] == *p) }
    fn is_locked(&self, p: &str) -> bool { let p = format!("{p}/").to_lowercase(); list(&self.repo["locked"]).iter().any(|x| x.as_str().is_some_and(|x| p.starts_with(x))) }

    pub(crate) fn load_files(&mut self, again: bool) {
        if !self.repo.is_null() && !again { return self.load_path(); }
        self.api("GET", "/api/files", None, |a, r| match r { Ok(v) => { a.repo = Rc::new(v); a.repo_error.clear(); a.load_path(); } Err(e) => a.repo_error = e });
    }
    fn load_path(&mut self) {
        let p = self.route.path.clone();
        if self.route.view != "files" { return; }
        if p == CHANGES {
            self.api("GET", "/api/files?history=1", None, move |a, r| match r { Ok(v) if a.route.path == CHANGES => a.changes = Rc::new(v["commits"].clone()), Ok(_) => {} Err(e) => a.repo_error = e });
        } else if self.is_file(&p) {
            self.api("GET", format!("/api/files?path={}", enc(&p)), None, move |a, r| match r {
                Ok(v) if a.route.view == "files" && a.route.path == p => {
                    let raw = s(&v["text"]);
                    let text = raw.replace("\r\n", "\n");
                    a.file = Some(OpenFile { path: p, sha: v["sha"].clone(), kind: s(&v["kind"]), draft: text.clone(), text, locked: b(&v["locked"]), crlf: raw.contains("\r\n"), image: s(&v["image"]) });
                }
                Ok(_) => {}
                Err(e) => a.repo_error = e,
            });
        }
    }
    /// Un seul envoi pour tous les changements, puis la liste est relue. `next` : la page à ouvrir ensuite.
    fn save_files(&mut self, body: Value, next: Option<String>) {
        if self.is_busy("files") { return; }
        // L'ancien « Annuler » ne vaut plus après un nouvel envoi.
        self.toasts.retain(|t| t.undo.is_none());
        self.toast("Envoi sur GitHub…", Tone::Muted);
        let undo = body["undo"].is_string();
        self.busy.insert("files".into());
        self.api("POST", "/api/files", Some(body), move |a, r| {
            a.busy.remove("files");
            a.toasts.retain(|t| t.text != "Envoi sur GitHub…");
            let v = match r { Ok(v) => v, Err(e) => return a.toast(e, Tone::Bad) };
            a.toast(s(&v["message"]), Tone::Ok);
            if !undo && b(&v["commit"]) { if let Some(t) = a.toasts.last_mut() { t.undo = Some(s(&v["commit"])); } }
            a.file = None;
            a.file_note.clear();
            a.picked.clear();
            a.changes = nil();
            a.api("GET", "/api/files", None, move |a, r| {
                match r { Ok(v) => a.repo = Rc::new(v), Err(e) => { a.repo_error = e; return; } }
                if a.route.view != "files" { return; }
                let mut to = next.unwrap_or_else(|| a.route.path.clone());
                // Dossier vidé : on remonte au premier dossier qui existe encore.
                while to != CHANGES && !to.is_empty() && !a.repo_files().iter().any(|f| f["path"].as_str().is_some_and(|p| p == to || p.starts_with(&format!("{to}/")))) { to = parent(&to).into(); }
                if to != a.route.path { a.go(Route::files(&to)); } else { a.load_path(); }
            });
        });
    }
    pub(crate) fn undo_files(&mut self, sha: String) { self.save_files(json!({ "undo": sha }), None); }
    pub(crate) fn save_open(&mut self) {
        let Some(f) = self.file.as_ref().filter(|f| f.dirty() && !f.locked) else { return };
        let text = if f.crlf { f.draft.replace('\n', "\r\n") } else { f.draft.clone() };
        let body = json!({ "changes": [{ "op": "write", "path": f.path, "sha": f.sha, "text": text }], "message": self.file_note });
        self.save_files(body, None);
    }
    pub(crate) fn send_files(&mut self, files: Vec<(String, Vec<u8>)>) {
        let p = self.route.path.clone();
        if self.repo.is_null() || p == CHANGES || self.is_file(&p) || self.is_locked(&p) { return self.toast("Ouvre d’abord le dossier où les mettre.", Tone::Bad); }
        if files.iter().map(|f| f.1.len()).sum::<usize>() > MAX { return self.toast("6 Mo maximum à la fois.", Tone::Bad); }
        let base = if p.is_empty() { p } else { format!("{p}/") };
        let old: Vec<String> = files.iter().filter(|f| self.is_file(&format!("{base}{}", f.0))).map(|f| f.0.clone()).collect();
        let changes: Vec<Value> = files.iter().map(|(n, b)| json!({ "op": "write", "path": format!("{base}{n}"), "base64": images::b64(b), "replace": true })).collect();
        let body = json!({ "changes": changes, "message": "" });
        if old.is_empty() { return self.save_files(body, None); }
        let more = if old.len() > 6 { format!(" et {} autres", old.len() - 6) } else { String::new() };
        self.confirm("Remplacer les fichiers ?", format!("Déjà sur GitHub : {}{more}.", old[..old.len().min(6)].join(", ")), "Remplacer", false, move |a| a.save_files(body, None));
    }
    fn delete_files(&mut self, paths: Vec<String>) {
        let k = self.repo_files().iter().filter(|f| f["path"].as_str().is_some_and(|x| paths.iter().any(|p| x == p || x.starts_with(&format!("{p}/"))))).count();
        let many = paths.len() > 1;
        let names = paths.iter().take(6).map(|p| leaf(p)).collect::<Vec<_>>().join(", ");
        let mut t = if many { format!("{names}{}. ", if paths.len() > 6 { "…" } else { "" }) } else { String::new() };
        if k > paths.len() { t += &format!("Ça fait {k} fichiers en tout. "); }
        t += "Tu pourras revenir en arrière avec « Annuler » ou « Derniers changements ».";
        let next = paths.contains(&self.route.path).then(|| parent(&self.route.path).to_string());
        self.confirm(if many { format!("Supprimer {} éléments ?", paths.len()) } else { format!("Supprimer {} ?", leaf(&paths[0])) }, t, "Supprimer", true, move |a| {
            // Le fichier ouvert s'en va : son brouillon aussi.
            if next.is_some() { a.file = None; }
            a.save_files(json!({ "changes": paths.iter().map(|p| json!({ "op": "delete", "path": p })).collect::<Vec<_>>(), "message": "" }), next)
        });
    }
    fn download(&mut self, path: String) {
        self.api("GET", format!("/api/files?path={}", enc(&path)), None, move |a, r| {
            let v = match r { Ok(v) => v, Err(e) => return a.toast(e, Tone::Bad) };
            let bytes = match v["kind"].as_str() { Some("text") => Some(s(&v["text"]).into_bytes()), Some("image") => images::data_url(&s(&v["image"])), _ => None };
            match bytes { Some(bytes) => a.out.push(Out::Save { name: leaf(&path).into(), bytes }), None => a.toast("Ce fichier se télécharge seulement sur GitHub.", Tone::Bad) }
        });
    }
    pub(super) fn ask_file(&mut self, ask: Ask) {
        let p = self.route.path.clone();
        let here = if p.is_empty() || p == CHANGES || self.is_file(&p) { String::new() } else { format!("{p}/") };
        self.ask_text = match &ask { Ask::Rename(f) => f.clone(), Ask::Copy(f) => copy_name(f), Ask::Move => here.trim_end_matches('/').into(), _ => here };
        self.ask = ask;
        self.ask_new = true;
    }
    pub(crate) fn folders(&self) -> Vec<String> {
        let mut all = BTreeSet::new();
        for f in self.repo_files() { let mut p = parent(f["path"].as_str().unwrap_or("")); while !p.is_empty() { all.insert(p.to_string()); p = parent(p); } }
        all.into_iter().filter(|p| !self.is_locked(p)).collect()
    }
    /// Le nom écrit dans la fenêtre « Nouveau fichier », « Renommer », « Copier » ou « Déplacer ».
    pub(crate) fn name_given(&mut self) {
        let to = self.ask_text.trim().trim_matches('/').to_string();
        let ask = std::mem::take(&mut self.ask);
        let one = |op: &str, from: &str, to: &str| json!({ "changes": [{ "op": op, "path": from, "to": to }], "message": "" });
        match ask {
            Ask::New if !to.is_empty() => self.save_files(json!({ "changes": [{ "op": "write", "path": to, "text": if to.ends_with(".json") { "{}\n" } else { "" } }], "message": "" }), Some(to)),
            Ask::Rename(f) if !to.is_empty() && to != f => { let next = (f == self.route.path).then(|| to.clone()); if next.is_some() { if self.file.as_ref().is_some_and(OpenFile::dirty) { return self.toast("Enregistre d’abord tes changements.", Tone::Bad); } self.file = None; } self.save_files(one("move", &f, &to), next) }
            Ask::Copy(f) if !to.is_empty() => self.save_files(one("copy", &f, &to), None),
            Ask::Move => {
                let moves: Vec<Value> = self.picked.iter().filter(|p| parent(p) != to).map(|p| json!({ "op": "move", "path": p, "to": if to.is_empty() { leaf(p).to_string() } else { format!("{to}/{}", leaf(p)) } })).collect();
                if moves.is_empty() { self.toast("Ils sont déjà dans ce dossier.", Tone::Muted) } else { self.save_files(json!({ "changes": moves, "message": "" }), None) }
            }
            _ => {}
        }
    }

    // -------------------------------------------------------------- affichage

    pub(super) fn page_files(&mut self, ui: &mut Ui) {
        if !self.repo_error.is_empty() { let t = self.repo_error.clone(); empty(ui, "GitHub n’est pas accessible", &t); ui.vertical_centered(|ui| if btn("Réessayer").small().show(ui).clicked() { self.repo_error.clear(); self.load_files(true); }); return; }
        if self.repo.is_null() { return loading(ui); }
        let path = self.route.path.clone();
        if path == CHANGES { return self.changes_list(ui); }
        if !self.find.trim().is_empty() {
            let q = plain(self.find.trim());
            let hits: Vec<_> = self.repo_files().iter().filter(|f| plain(&s(&f["path"])).contains(&q)).map(|f| (s(&f["path"]), 0, n(&f["size"]))).collect();
            if hits.is_empty() { return empty(ui, "Aucun fichier avec ce nom", "Essaie une autre recherche."); }
            let total = hits.len();
            self.file_list(ui, &hits[..total.min(100)], true);
            if total > 100 { hint(ui, format!("Les 100 premiers sur {total}. Précise ta recherche.")); }
            return;
        }
        self.crumbs(ui, &path);
        if self.is_file(&path) { return self.open_file(ui, &path); }
        let all = inside(self.repo_files(), &path);
        if all.is_empty() && !path.is_empty() { return empty(ui, "Dossier introuvable", "Ce dossier n’existe pas sur GitHub."); }
        let locked = !path.is_empty() && self.is_locked(&path);
        let free = !self.is_busy("files");
        wrap(ui, |ui| {
            if !locked {
                if btn("Nouveau fichier").small().primary().enabled(free).show(ui).clicked() { self.ask_file(Ask::New); }
                if btn("Envoyer des fichiers").small().enabled(free).show(ui).clicked() { self.picking.clear(); self.out.push(Out::Pick { images: false, many: true }); }
            }
            if btn("Derniers changements").small().show(ui).clicked() { self.go(Route::files(CHANGES)); }
            if !path.is_empty() {
                if !locked && btn("Renommer").small().ghost().enabled(free).show(ui).clicked() { self.ask_file(Ask::Rename(path.clone())); }
                if btn("Supprimer").small().ghost().danger().enabled(free).show(ui).clicked() { self.delete_files(vec![path.clone()]); }
            }
        });
        hint(ui, if locked { "Les fichiers de ce bot se lisent, mais ne se modifient pas depuis l’appli." } else { "Ce que tu changes ici part directement sur GitHub. Les bots le reçoivent quand tu fais /sync. Tu peux aussi lâcher des fichiers sur la fenêtre." });
        self.file_list(ui, &all, false);
    }
    fn crumbs(&mut self, ui: &mut Ui, path: &str) {
        ui.horizontal_wrapped(|ui| {
            ui.spacing_mut().item_spacing.x = 4.0;
            let k = sk(ui);
            let parts: Vec<&str> = path.split('/').filter(|x| !x.is_empty()).collect();
            for (j, name) in std::iter::once("Bot-plz").chain(parts.iter().map(|p| if *p == CHANGES { "Derniers changements" } else { p })).enumerate() {
                if j > 0 { text(ui, "/", body(14.0), k.muted); }
                let last = j == parts.len();
                let z = sized(ui.ctx(), name, strong(14.0));
                let (r, _) = ui.allocate_exact_size(vec2(z.x + 8.0, 28.0), Sense::hover());
                if last { put_text(ui.painter(), r, Align2::CENTER_CENTER, name, strong(14.0), k.text); continue; }
                let resp = hit(ui, r, ("miette", j), &format!("Ouvrir {name}"), false);
                put_text(ui.painter(), r, Align2::CENTER_CENTER, name, strong(14.0), if resp.hovered() { k.text } else { k.accent });
                focus(ui.painter(), &resp, r, 8.0);
                if resp.clicked() { self.go(Route::files(&parts[..j].join("/"))); }
            }
        });
    }
    fn pick(&mut self, all: &[(String, usize, f64)], j: usize, range: bool) {
        let p = &all[j].0;
        let on = !self.picked.contains(p);
        // Maj + clic : tout ce qu'il y a entre les deux.
        let (a, z) = match self.last_pick.filter(|_| range) { Some(l) if l < all.len() => (l.min(j), l.max(j)), _ => (j, j) };
        for x in &all[a..=z] { if on { self.picked.insert(x.0.clone()); } else { self.picked.remove(&x.0); } }
        self.last_pick = Some(j);
    }
    fn file_list(&mut self, ui: &mut Ui, all: &[(String, usize, f64)], full: bool) {
        let free = !self.is_busy("files");
        boxed(ui, Glass::Card, 26.0, 12.0, |ui| {
            ui.spacing_mut().item_spacing.y = 0.0;
            let k = sk(ui);
            let w = ui.available_width();
            ui.horizontal(|ui| {
                let (r, _) = ui.allocate_exact_size(vec2(150.0, 36.0), Sense::hover());
                let every = !all.is_empty() && all.iter().all(|x| self.picked.contains(&x.0));
                let some = !every && all.iter().any(|x| self.picked.contains(&x.0));
                if tick_box(ui, at(r, 8.0, 8.0, 20.0, 20.0), "tout", "Tout cocher", every, some).clicked() { for x in all { if every { self.picked.remove(&x.0); } else { self.picked.insert(x.0.clone()); } } }
                put_text(ui.painter(), at(r, 38.0, 0.0, 110.0, 36.0), Align2::LEFT_CENTER, "Tout cocher", body(13.0), k.text2);
                if !self.picked.is_empty() { right(ui, |ui| {
                    if btn("Supprimer").small().danger().name("Supprimer les éléments cochés").enabled(free).show(ui).clicked() { let p = self.picked.iter().cloned().collect(); self.delete_files(p); }
                    if !self.picked.iter().any(|p| self.is_locked(p)) && btn("Déplacer").small().enabled(free).show(ui).clicked() { self.ask_file(Ask::Move); }
                    if btn("Tout décocher").small().ghost().show(ui).clicked() { self.picked.clear(); }
                    text(ui, format!("{} choisi{}", self.picked.len(), if self.picked.len() > 1 { "s" } else { "" }), strong(13.0), k.text);
                }); }
            });
            for (j, (p, dir, z)) in all.iter().enumerate() {
                let name = if full { p.as_str() } else { leaf(p) };
                let (r, _) = ui.allocate_exact_size(vec2(w, 42.0), Sense::hover());
                if !ui.is_rect_visible(r) { continue; }
                ui.painter().hline(r.x_range(), r.top(), egui::Stroke::new(1.0, k.line));
                let resp = hit(ui, r, ("fichier", p), &format!("Ouvrir {name}"), false);
                let on = self.picked.contains(p);
                if on || resp.hovered() || resp.contains_pointer() { ui.painter().rect_filled(r.shrink2(vec2(0.0, 1.0)), 12.0, if on { k.on } else { k.hover }); }
                if tick_box(ui, at(r, 8.0, 11.0, 20.0, 20.0), ("coche", p), &format!("Choisir {name}"), on, false).clicked() { let shift = ui.input(|i| i.modifiers.shift); self.pick(all, j, shift); }
                icon(ui.painter(), if *dir > 0 { ico::FOLDER } else if is_image(p) { ico::PICTURE } else { ico::FILE }, at(r, 40.0, 12.0, 18.0, 18.0), if *dir > 0 { k.accent } else { k.text2 }, 1.6);
                let lock = self.is_locked(p);
                let mut acts: Vec<(&'static str, &str, u8)> = vec![(ico::TRASH, "Supprimer", 3)];
                if *dir == 0 { acts.push((ico::SAVE, "Télécharger", 2)); }
                if !lock { acts.push((ico::COPY, "Copier", 1)); acts.push((ico::PEN, "Renommer", 0)); }
                let info = if *dir > 0 { plural(*dir as i64, "fichier") } else { size(*z) };
                let right_w = 4.0 * 34.0 + 80.0;
                put_text(ui.painter(), at(r, 68.0, 0.0, w - 68.0 - right_w, 42.0), Align2::LEFT_CENTER, name, strong(13.5), k.text);
                put_text(ui.painter(), at(r, w - right_w, 0.0, 74.0, 42.0), Align2::RIGHT_CENTER, &info, body(12.5), k.muted);
                for (m, (ic, t, what)) in acts.into_iter().enumerate() {
                    let q = Rect::from_center_size(pos2(r.right() - 20.0 - m as f32 * 34.0, r.center().y), Vec2::splat(30.0));
                    let a = hit(ui, q, ("agir", p, what), &format!("{t} {name}"), false).on_hover_text(t);
                    if a.hovered() { ui.painter().rect_filled(q, 10.0, k.on); }
                    icon(ui.painter(), ic, q.shrink(7.0), if what == 3 { k.bad } else { k.text2 }, 1.6);
                    focus(ui.painter(), &a, q, 10.0);
                    if a.clicked() && free { match what { 0 => self.ask_file(Ask::Rename(p.clone())), 1 => self.ask_file(Ask::Copy(p.clone())), 2 => self.download(p.clone()), _ => self.delete_files(vec![p.clone()]) } }
                }
                focus(ui.painter(), &resp, r, 12.0);
                if resp.clicked() { self.find.clear(); self.go(Route::files(p)); }
            }
        });
    }
    fn open_file(&mut self, ui: &mut Ui, path: &str) {
        let locked = self.is_locked(path);
        let free = !self.is_busy("files");
        wrap(ui, |ui| {
            if btn("Anciennes versions").small().show(ui).clicked() { let u = format!("{}/commits/{}/{}", s(&self.repo["url"]), s(&self.repo["branch"]), path.split('/').map(enc).collect::<Vec<_>>().join("/")); self.out.push(Out::Open(u)); }
            if self.file.as_ref().is_some_and(|f| f.kind != "other") && btn("Télécharger").small().show(ui).clicked() { self.download(path.into()); }
            if !locked && btn("Renommer").small().enabled(free).show(ui).clicked() { self.ask_file(Ask::Rename(path.into())); }
            if btn("Supprimer").small().danger().enabled(free).show(ui).clicked() { self.delete_files(vec![path.into()]); }
        });
        let Some(mut f) = self.file.take() else { return loading(ui) };
        match f.kind.as_str() {
            "image" => card(ui, "", |ui| match self.img(&f.image.clone(), 1200) {
                Some((t, z)) => { let k = (ui.available_width() / z[0] as f32).min(520.0 / z[1] as f32).min(1.0); let (r, _) = ui.allocate_exact_size(vec2(z[0] as f32, z[1] as f32) * k, Sense::hover()); picture(ui.painter(), t, r, 12.0); }
                None => { hint(ui, "Cette image ne s’affiche pas ici."); }
            }),
            "text" => {
                let high = (ui.ctx().content_rect().height() - 330.0).max(240.0);
                boxed(ui, Glass::Card, 22.0, 10.0, |ui| {
                    let k = sk(ui);
                    egui::ScrollArea::both().id_salt(("code", path)).max_height(high).auto_shrink([false, true]).show(ui, |ui| ui.horizontal_top(|ui| {
                        let rows = f.draft.split('\n').count();
                        let t = (1..=rows).map(|x| x.to_string()).collect::<Vec<_>>().join("\n");
                        ui.add(egui::Label::new(egui::RichText::new(t).font(mono(12.5)).color(k.muted)).extend().halign(egui::Align::Max));
                        let e = egui::TextEdit::multiline(&mut f.draft).id(ui.scope_id().with("texte")).code_editor().font(mono(12.5)).frame(egui::Frame::NONE).margin(egui::Margin::ZERO).interactive(!f.locked).desired_width(f32::INFINITY).show(ui);
                        let _ = e.response.response.accessible_name(format!("Contenu de {}", leaf(path)));
                    }));
                });
                if f.locked { hint(ui, "Les fichiers de ce bot se lisent, mais ne se modifient pas depuis l’appli."); } else {
                    let ready = f.dirty() && free;
                    let mut go = false;
                    ui.horizontal(|ui| {
                        let z = btn("Enregistrer sur GitHub").size(ui.ctx()).x;
                        ui.scope(|ui| { ui.set_max_width(ui.available_width() - z - 8.0); let r = field(ui, "note", &mut self.file_note, Field { hint: "Ce que tu as changé (facultatif)", max: 150, ..Default::default() }); go = entered(ui, &r) && ready; });
                        go |= btn("Enregistrer sur GitHub").primary().enabled(ready).show(ui).clicked();
                    });
                    if go { self.file = Some(f); self.save_open(); return; }
                }
            }
            _ => empty(ui, "Pas d’aperçu", "Ce fichier ne s’affiche pas ici."),
        }
        self.file = Some(f);
    }
    fn changes_list(&mut self, ui: &mut Ui) {
        self.crumbs(ui, CHANGES);
        let c = self.changes.clone();
        if c.is_null() { return loading(ui); }
        hint(ui, "« Annuler » remet les fichiers comme avant ce changement. Fais ensuite /sync.");
        let free = !self.is_busy("files");
        for x in list(&c) {
            let (sha, name) = (s(&x["sha"]), s(&x["title"]));
            let when = x["at"].as_i64().or_else(|| chrono::DateTime::parse_from_rfc3339(x["at"].as_str()?).ok().map(|d| d.timestamp_millis())).unwrap_or(0);
            self.list_row(ui, |_, _| {}, &name, &format!("{}, {}", s(&x["by"]), date_hour(when)), 170.0, |a, ui| {
                if btn("Voir").small().ghost().name(format!("Voir « {name} » sur GitHub")).show(ui).clicked() { let u = format!("{}/commit/{sha}", s(&a.repo["url"])); a.out.push(Out::Open(u)); }
                if b(&x["undo"]) && btn("Annuler").small().name(format!("Annuler « {name} »")).enabled(free).show(ui).clicked() {
                    let sha = sha.clone();
                    a.confirm("Annuler ce changement ?", format!("« {name} ». Les fichiers touchés reviennent comme avant."), "Annuler le changement", true, move |a| a.undo_files(sha));
                }
            });
        }
    }
}

fn tick_box(ui: &Ui, r: Rect, id: impl std::hash::Hash + std::fmt::Debug, name: &str, on: bool, some: bool) -> egui::Response {
    let resp = ui.interact(r.expand(6.0), ui.scope_id().with(id), Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand);
    resp.widget_info(|| egui::WidgetInfo::selected(egui::Role::CheckBox, true, on, name));
    let k = sk(ui);
    if on || some { ui.painter().rect_filled(r, 7.0, k.fill); icon(ui.painter(), if on { ico::CHECK } else { "M6 12h12" }, r.shrink(3.0), Color32::WHITE, 2.6); }
    else { ui.painter().rect_stroke(r, 7.0, egui::Stroke::new(1.5, if resp.hovered() { k.text2 } else { k.muted }), egui::StrokeKind::Inside); }
    focus(ui.painter(), &resp, r, 7.0);
    resp
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paths() {
        assert_eq!(copy_name("web/logo.min.png"), "web/logo.min-copie.png");
        assert_eq!(copy_name("LICENSE"), "LICENSE-copie");
        assert_eq!(copy_name("a.b/.env"), "a.b/.env-copie");
        let f = vec![json!({ "path": "b.js", "size": 3 }), json!({ "path": "web/a.js", "size": 1 }), json!({ "path": "web/x/c.js", "size": 1 }), json!({ "path": "A.js", "size": 2 }), json!({ "path": "website.txt", "size": 2 })];
        assert_eq!(inside(&f, "").iter().map(|x| (x.0.as_str(), x.1)).collect::<Vec<_>>(), [("web", 2), ("A.js", 0), ("b.js", 0), ("website.txt", 0)]);
        assert_eq!(inside(&f, "web").iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["web/x", "web/a.js"]);
    }
}
