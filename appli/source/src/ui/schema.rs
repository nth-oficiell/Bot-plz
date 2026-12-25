//! Les pages de réglages : le manager envoie la liste des champs, une seule fonction les dessine tous.
use super::{fmt::*, kit::*, *};
use egui::{vec2, Rect, Sense, Ui, Vec2};

/// La valeur d'un champ, dans la forme que le manager attend.
fn shape(f: &Value, v: &Value) -> Value {
    match f["type"].as_str().unwrap_or("") {
        "bool" => json!(b(v)),
        "roles" | "channels" | "choices" | "lines" => json!(list(v).iter().map(s).filter(|t| !t.trim().is_empty()).collect::<Vec<_>>()),
        // « abc » part tel quel : le manager explique ce qui ne va pas.
        "number" => if v.is_number() || !s(v).is_empty() { v.clone() } else { Value::Null },
        "channel" | "role" => { let t = s(v); if t.is_empty() { Value::Null } else { json!(t) } }
        "color" => json!(s(v).trim().to_lowercase()),
        "image" => { let t = s(v); json!(if t.starts_with("data:image/") { t } else { String::new() }) }
        "list" => json!(list(v).iter().map(|it| {
            let mut o = Map::new();
            if !it["_id"].is_null() { o.insert("_id".into(), it["_id"].clone()); }
            for x in list(&f["fields"]) { let k = s(&x["key"]); o.insert(k.clone(), shape(x, it.get(&k).unwrap_or(&x["value"]))); }
            Value::Object(o)
        }).collect::<Vec<_>>()),
        _ => json!(s(v)),
    }
}
/// Ce qui change par rapport au manager, prêt à partir.
fn keep(f: &Value, v: &Value) -> Option<Value> { let v = shape(f, v); (v != shape(f, &f["value"])).then_some(v) }

fn channels(c: &Value, f: &Value) -> Vec<(String, String)> {
    let from = f["source"].as_str().unwrap_or("text");
    list(&c["channels"][from]).iter().map(|x| (s(&x["id"]), format!("{}{}", match i(&x["type"]) { 2 | 13 => "Vocal : ", 4 => "Catégorie : ", _ => "#" }, s(&x["name"])))).collect()
}
fn roles(c: &Value, usable: bool, now: &str) -> Vec<(String, String)> { list(&c["roles"]).iter().filter(|r| !usable || b(&r["usable"]) || s(&r["id"]) == now).map(|x| (s(&x["id"]), format!("@{}", s(&x["name"])))).collect() }
fn options(f: &Value) -> Vec<(String, String)> { list(&f["options"]).iter().map(|o| (s(&o["value"]), s(&o["label"]))).collect() }

impl App {
    /// Un champ. Vrai s'il a changé.
    fn one(&mut self, ui: &mut Ui, f: &Value, v: &mut Value, c: &Value, at: &str) -> bool {
        let kind = f["type"].as_str().unwrap_or("");
        let on = !b(&f["readOnly"]);
        let name = s(&f["label"]);
        let help = if on { s(&f["hint"]) } else { let l = s(&f["lockHint"]); if l.is_empty() { "Réservé aux owners.".into() } else { l } };
        let sk = sk(ui);
        if kind == "bool" {
            let mut x = b(v);
            let hit = boxed(ui, Glass::Inner, 18.0, egui::Margin::symmetric(14, 8), |ui| option(ui, &mut x, &name, &help, on)).inner;
            if hit { *v = json!(x); }
            return hit;
        }
        let mut hit = false;
        if kind != "list" { label(ui, &name); }
        let mut one_of = |ui: &mut Ui, v: &mut Value, all: Vec<(String, String)>, empty: &str| {
            let mut all = all;
            if !b(&f["required"]) && kind != "select" { all.insert(0, (String::new(), "Aucun".into())); }
            if let Some(k) = select(ui, at, &all, &s(v), empty, &name, on) { *v = json!(k); hit = true; }
        };
        let empty = if b(&f["required"]) { "Choisir…" } else { "Aucun" };
        match kind {
            "select" => one_of(ui, v, options(f), "Choisir…"),
            "channel" => one_of(ui, v, channels(c, f), empty),
            "role" => { let now = s(v); one_of(ui, v, roles(c, b(&f["give"]), &now), empty) }
            "roles" | "channels" | "choices" => {
                let all = match kind { "roles" => roles(c, false, ""), "channels" => channels(c, f), _ => options(f) };
                let mut now: Vec<String> = list(v).iter().map(s).collect();
                let mut out = None;
                boxed(ui, Glass::Inner, 18.0, 10.0, |ui| {
                    wrap(ui, |ui| for id in &now {
                        let Some((_, l)) = all.iter().find(|(k, _)| k == id) else { continue };
                        if chip(ui, l, on) { out = Some(id.clone()); }
                    });
                    if on {
                        let rest: Vec<_> = all.iter().filter(|(k, _)| !now.contains(k)).cloned().collect();
                        ui.scope(|ui| { ui.set_max_width(260.0); if let Some(k) = select(ui, at, &rest, "", "Ajouter…", &format!("Ajouter : {name}"), !rest.is_empty()) { now.push(k); hit = true; } });
                    }
                });
                if let Some(id) = out { now.retain(|x| *x != id); hit = true; }
                if hit { *v = json!(now); }
            }
            "image" => {
                let wide = f["shape"] == "banner";
                let src = s(v);
                let z = if wide { vec2(272.0, 96.0) } else { Vec2::splat(72.0) };
                ui.horizontal(|ui| {
                    let (r, _) = ui.allocate_exact_size(z, Sense::hover());
                    ui.painter().extend(glass(ui.ctx(), r, 18.0, Glass::Inner));
                    if let Some((t, [w, h])) = self.img(&src, 544) {
                        let k = (z.x / w as f32).min(z.y / h as f32);
                        picture(ui.painter(), t, Rect::from_center_size(r.center(), vec2(w as f32, h as f32) * k), 18.0);
                    } else { icon(ui.painter(), ico::PICTURE, Rect::from_center_size(r.center(), Vec2::splat(26.0)), sk.muted, 1.6); }
                    if on && btn("Choisir une image").small().name(format!("Choisir une image : {name}")).show(ui).clicked() { self.picking = at.into(); self.out.push(Out::Pick { images: true, many: false }); }
                });
            }
            "lines" | "textarea" => {
                let mut t = self.typing.get(at).cloned().unwrap_or_else(|| if kind == "lines" { list(v).iter().map(s).collect::<Vec<_>>().join("\n") } else { s(v) });
                let hold = if kind == "lines" && s(&f["placeholder"]).is_empty() { "Un par ligne".to_string() } else { s(&f["placeholder"]) };
                let max = if kind == "lines" { 20000 } else { f["maxLength"].as_u64().unwrap_or(2000) as usize };
                if field(ui, at, &mut t, Field { hint: &hold, name: &name, max, on, rows: 4, ..Default::default() }).changed() {
                    *v = if kind == "lines" { json!(t.lines().map(str::trim).filter(|x| !x.is_empty()).collect::<Vec<_>>()) } else { json!(t) };
                    self.typing.insert(at.into(), t);
                    hit = true;
                }
                if kind == "lines" && help.is_empty() { hint(ui, "Un par ligne."); }
            }
            "number" => {
                let mut t = self.typing.get(at).cloned().unwrap_or_else(|| s(v).replace('.', ","));
                let r = ui.scope(|ui| { ui.set_max_width(220.0); field(ui, at, &mut t, Field { hint: "", name: &name, max: 20, on, ..Default::default() }) }).inner;
                if r.changed() {
                    let clean: String = t.trim().replace(',', ".").replace([' ', '\u{202f}'], "");
                    *v = if clean.is_empty() { Value::Null } else { match clean.parse::<f64>() { Ok(x) if x.is_finite() => if x.fract() == 0.0 && x.abs() < 9e15 { json!(x as i64) } else { json!(x) }, _ => json!(t.clone()) } };
                    self.typing.insert(at.into(), t);
                    hit = true;
                }
                let bad = if v.is_string() && !s(v).is_empty() && self.typing.contains_key(at) { Some("Écris un nombre.".to_string()) }
                    else if v.is_number() && f["min"].is_number() && n(v) < n(&f["min"]) { Some(format!("{} au moins.", num(&f["min"]))) }
                    else if v.is_number() && f["max"].is_number() && n(v) > n(&f["max"]) { Some(format!("{} au plus.", num(&f["max"]))) } else { None };
                if let Some(t) = bad { text(ui, t, body(12.5), sk.bad); }
            }
            "color" => {
                let mut t = s(v);
                ui.horizontal(|ui| {
                    let mut c3 = egui::Color32::from_hex(&t).map(|c| [c.r(), c.g(), c.b()]).unwrap_or([139, 124, 255]);
                    ui.spacing_mut().interact_size = vec2(44.0, 34.0);
                    if ui.color_edit_button_srgb(&mut c3).changed() && on { t = format!("#{:02x}{:02x}{:02x}", c3[0], c3[1], c3[2]); hit = true; }
                    ui.scope(|ui| { ui.set_max_width(130.0); let hold = if s(&f["placeholder"]).is_empty() { "Aucune".to_string() } else { s(&f["placeholder"]) }; hit |= field(ui, at, &mut t, Field { hint: &hold, name: &name, max: 7, on, ..Default::default() }).changed(); });
                });
                if hit { *v = json!(t); }
            }
            "list" => {
                let mut all = list(v).to_vec();
                let mut out = None;
                let fields = list(&f["fields"]);
                for (k, it) in all.iter_mut().enumerate() {
                    boxed(ui, Glass::Inner, 20.0, 14.0, |ui| {
                        ui.push_id((at, k), |ui| self.fields(ui, fields, c, &format!("{at}/{k}"), &mut |a, ui, x, p| {
                            let key = s(&x["key"]);
                            let mut one = it.get(&key).cloned().unwrap_or_else(|| x["value"].clone());
                            if a.one(ui, x, &mut one, c, p) { it[&key] = one; hit = true; }
                        }));
                        if on && btn("Retirer").small().danger().icon(ico::TRASH).name(format!("Retirer l’élément {}", k + 1)).show(ui).clicked() { out = Some(k); }
                    });
                }
                if let Some(k) = out { all.remove(k); let p = format!("{at}/"); self.typing.retain(|x, _| !x.starts_with(&p)); hit = true; }
                let add = s(&f["addLabel"]);
                if on && btn(if add.is_empty() { "Ajouter" } else { &add }).small().icon(ico::PLUS).show(ui).clicked() {
                    let max = i(&f["maxItems"]);
                    if max > 0 && all.len() as i64 >= max { self.toast(format!("{max} maximum."), Tone::Bad); }
                    else { all.push(Value::Object(fields.iter().map(|x| (s(&x["key"]), shape(x, &x["value"]))).collect())); hit = true; }
                }
                if hit { *v = json!(all); }
            }
            _ => {
                let mut t = s(v);
                let secret = kind == "secret";
                let hold = if secret { if b(&f["isSet"]) { "•••••••• (déjà rempli)".into() } else { "Non rempli".into() } } else { s(&f["placeholder"]) };
                if field(ui, at, &mut t, Field { hint: &hold, name: &name, secret, max: f["maxLength"].as_u64().unwrap_or(300) as usize, on, ..Default::default() }).changed() { *v = json!(t); hit = true; }
            }
        }
        if !help.is_empty() && kind != "list" { hint(ui, help); }
        hit
    }

    /// Les champs d'une section : sur deux colonnes quand ils sont courts, et ceux d'une même ligne ensemble.
    fn fields(&mut self, ui: &mut Ui, all: &[Value], _c: &Value, at: &str, draw: &mut dyn FnMut(&mut App, &mut Ui, &Value, &str)) {
        let long = |f: &Value| matches!(f["type"].as_str(), Some("list" | "roles" | "channels" | "choices" | "lines" | "textarea" | "bool")) || f["shape"] == "banner";
        let path = |f: &Value| format!("{at}/{}", s(&f["key"]));
        let mut k = 0;
        while k < all.len() {
            let row = s(&all[k]["row"]);
            let mut z = k + 1;
            if !row.is_empty() { while z < all.len() && s(&all[z]["row"]) == row { z += 1; } } else if !long(&all[k]) { while z < all.len() && !long(&all[z]) && s(&all[z]["row"]).is_empty() { z += 1; } }
            let part = &all[k..z];
            if !row.is_empty() { text(ui, &row, strong(13.5), sk(ui).text); }
            grid(ui, part.len(), 230.0, 2, |ui, j| { ui.push_id(path(&part[j]), |ui| { ui.spacing_mut().item_spacing.y = 5.0; draw(self, ui, &part[j], &path(&part[j])) }); });
            k = z;
        }
    }

    pub(super) fn settings_page(&mut self, ui: &mut Ui) {
        if !self.cfg_error.is_empty() { return empty(ui, "Réglages indisponibles", &self.cfg_error.clone()); }
        let c = self.cfg.clone();
        if c.is_null() { return loading(ui); }
        let all = list(&c["sections"]);
        let Some(sec) = all.iter().find(|x| s(&x["id"]) == self.route.section).or(all.first()) else { return empty(ui, "Rien à régler", "Ce bot n’a pas de réglage ici.") };
        let now = s(&sec["id"]);
        let wide = ui.available_width() > 700.0;
        if all.len() > 1 && !wide {
            let opts: Vec<_> = all.iter().map(|x| (s(&x["id"]), if s(&x["group"]).is_empty() { s(&x["title"]) } else { format!("{} : {}", s(&x["group"]), s(&x["title"])) })).collect();
            if let Some(k) = select(ui, "sections", &opts, &now, "", "Page de réglages", true) { self.go(Route { section: k, ..self.route.clone() }); }
            ui.add_space(4.0);
        }
        let split = all.len() > 1 && wide;
        let full = ui.available_width();
        ui.horizontal_top(|ui| {
            ui.spacing_mut().item_spacing.x = 16.0;
            if split { ui.vertical(|ui| { ui.set_width(218.0); boxed(ui, Glass::Card, 24.0, 10.0, |ui| self.section_list(ui, all, &now)); }); }
            ui.vertical(|ui| {
                ui.set_width(if split { full - 234.0 } else { full });
                card(ui, &s(&sec["title"]), |ui| {
                    let d = s(&sec["desc"]);
                    if !d.is_empty() { hint(ui, d); }
                    let fields = list(&sec["fields"]);
                    self.fields(ui, fields, &c, &now, &mut |a, ui, f, at| {
                        let key = s(&f["key"]);
                        let mut v = a.draft.get(&key).cloned().unwrap_or_else(|| f["value"].clone());
                        if a.one(ui, f, &mut v, &c, at) {
                            match keep(f, &v) { Some(v) => { a.draft.insert(key, v); } None => { a.draft.remove(&key); } }
                        }
                    });
                    for x in list(&sec["actions"]) { self.section_action(ui, x, b(&x["primary"]), true); }
                    if sec["items"].is_array() {
                        let items = list(&sec["items"]);
                        if items.is_empty() { let e = s(&sec["empty"]); hint(ui, if e.is_empty() { "Rien pour l’instant.".into() } else { e }); }
                        for it in items { row_box(ui, |ui| { ui.horizontal_wrapped(|ui| {
                            let url = s(&it["url"]);
                            ui.vertical(|ui| {
                                ui.set_width((ui.available_width() - 120.0 * list(&it["actions"]).len() as f32).max(160.0));
                                let c = sk(ui);
                                let r = text(ui, s(&it["title"]), strong(14.0), if url.is_empty() { c.text } else { c.accent });
                                if !url.is_empty() && r.interact(Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { self.out.push(Out::Open(url)); }
                                if !s(&it["sub"]).is_empty() { hint(ui, s(&it["sub"])); }
                            });
                            for x in list(&it["actions"]) { self.section_action(ui, x, false, false); }
                        }); }); }
                    }
                });
            });
        });
        if !self.draft.is_empty() { ui.add_space(74.0); }
    }
    fn section_action(&mut self, ui: &mut Ui, x: &Value, primary: bool, help: bool) {
        let (id, l, ask) = (s(&x["id"]), s(&x["label"]), s(&x["confirm"]));
        let free = !self.is_busy("action") && !self.is_busy("cfg");
        let mut hit = false;
        let mut draw = |ui: &mut Ui| { let b = btn(&l).small().enabled(free); hit = if primary { b.primary() } else { b }.show(ui).clicked(); };
        if help { ui.horizontal_wrapped(|ui| { draw(ui); let t = s(&x["hint"]); if !t.is_empty() { hint(ui, t); } }); } else { draw(ui); }
        if !hit { return; }
        if ask.is_empty() { self.guild_action(id) } else { self.confirm(format!("{l} ?"), ask, &l.clone(), true, move |a| a.guild_action(id)) }
    }
    fn section_list(&mut self, ui: &mut Ui, all: &[Value], now: &str) {
        let k = sk(ui);
        ui.spacing_mut().item_spacing.y = 2.0;
        let mut group = String::new();
        for x in all {
            let g = s(&x["group"]);
            if g != group { if !group.is_empty() { ui.add_space(8.0); } if !g.is_empty() { ui.horizontal(|ui| { ui.add_space(9.0); text(ui, &g, body(12.0), k.muted); }); } group = g; }
            let (id, t) = (s(&x["id"]), s(&x["title"]));
            let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 34.0), Sense::hover());
            let resp = hit(ui, r, ("section", &id), &t, id == now);
            if id == now { ui.painter().extend(glass(ui.ctx(), r, 14.0, Glass::On)); } else if resp.hovered() { ui.painter().extend(glass(ui.ctx(), r, 14.0, Glass::Inner)); }
            put_text(ui.painter(), Rect::from_min_max(r.min + vec2(11.0, 0.0), r.max - vec2(22.0, 0.0)), egui::Align2::LEFT_CENTER, &t, if id == now { strong(13.5) } else { body(13.5) }, k.text);
            let head = &x["fields"][0];
            let changed = list(&x["fields"]).iter().any(|f| self.draft.contains_key(&s(&f["key"])));
            let on = head["type"] == "bool" && b(self.draft.get(&s(&head["key"])).unwrap_or(&head["value"]));
            if changed || on { ui.painter().circle_filled(r.right_center() - vec2(13.0, 0.0), 4.0, if changed { k.warn } else { k.ok }); }
            focus(ui.painter(), &resp, r, 14.0);
            if resp.clicked() { self.go(Route { section: id, ..self.route.clone() }); }
        }
    }

    /// Enregistre, puis fait `then` si tout s'est bien passé.
    pub(super) fn save_cfg(&mut self, then: impl FnOnce(&mut App) + 'static) {
        if self.draft.is_empty() { return then(self); }
        let r = self.route.clone();
        let Some(p) = Self::cfg_path(&r) else { return };
        let profile = self.draft.keys().any(|k| k.starts_with("pf."));
        self.post("cfg", p, json!({ "values": self.draft }), move |a, v| {
            if a.route.scope() != r.scope() { return; }
            if v["settings"].is_object() { a.cfg = Rc::new(v["settings"].clone()); }
            a.draft.clear();
            a.typing.clear();
            if s(&v["message"]).is_empty() { a.toast("Réglages enregistrés.", Tone::Ok); }
            if profile { a.after_act(r.id); }
            then(a);
        });
    }
    fn guild_action(&mut self, id: String) {
        let r = self.route.clone();
        self.save_cfg(move |a| a.post("action", format!("/api/bots/{}/guilds/{}/action", r.id, r.gid), json!({ "action": id }), move |a, _| if a.route.scope() == r.scope() && a.draft.is_empty() { a.load_cfg() }));
    }
    /// L'image choisie rejoint son champ : « section/clé », ou « section/clé/2/sous-clé » dans une liste.
    pub(super) fn take_image(&mut self, at: &str, bytes: &[u8]) {
        let c = self.cfg.clone();
        let Some((sec, rest)) = at.split_once('/') else { return };
        let Some(sec) = list(&c["sections"]).iter().find(|x| s(&x["id"]) == sec) else { return };
        let Some(f) = list(&sec["fields"]).iter().find(|f| { let k = s(&f["key"]); rest == k || rest.starts_with(&format!("{k}/")) }) else { return };
        let key = s(&f["key"]);
        let deep = rest[key.len()..].trim_start_matches('/').split_once('/').and_then(|(k, sub)| Some((k.parse::<usize>().ok()?, sub.to_string())));
        let leaf = deep.as_ref().and_then(|(_, sub)| list(&f["fields"]).iter().find(|x| s(&x["key"]) == *sub)).unwrap_or(f);
        match images::prepare(bytes, leaf["shape"] == "banner") {
            Err(e) => self.toast(e, Tone::Bad),
            Ok(u) => {
                let mut v = self.draft.get(&key).cloned().unwrap_or_else(|| f["value"].clone());
                match deep { Some((k, sub)) => if let Some(it) = v.get_mut(k) { it[&sub] = json!(u); }, None => v = json!(u) }
                if let Some(v) = keep(f, &v) { self.draft.insert(key, v); }
            }
        }
    }
    pub(super) fn drop_draft(&mut self) { self.draft.clear(); self.typing.clear(); }
}

fn chip(ui: &mut Ui, t: &str, on: bool) -> bool {
    let k = sk(ui);
    let w = (sized(ui.ctx(), t, body(13.0)).x + if on { 40.0 } else { 22.0 }).min(ui.available_width().max(80.0));
    let (r, _) = ui.allocate_exact_size(vec2(w, 28.0), Sense::hover());
    ui.painter().extend(glass(ui.ctx(), r, 14.0, Glass::On));
    put_text(ui.painter(), Rect::from_min_max(r.min + vec2(11.0, 0.0), r.max - vec2(if on { 27.0 } else { 8.0 }, 0.0)), egui::Align2::LEFT_CENTER, t, body(13.0), k.text);
    if !on { return false; }
    let x = Rect::from_center_size(r.right_center() - vec2(14.0, 0.0), Vec2::splat(24.0));
    let resp = hit(ui, x, ("retire", t), &format!("Retirer {t}"), false);
    icon(ui.painter(), ico::CLOSE, x.shrink(6.0), if resp.hovered() { k.bad } else { k.muted }, 1.8);
    focus(ui.painter(), &resp, x, 12.0);
    resp.clicked()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn values_as_the_manager_wants_them() {
        let f = |t: &str, v: Value| json!({ "type": t, "value": v });
        assert_eq!(shape(&f("channel", json!("")), &json!("")), Value::Null);
        assert_eq!(shape(&f("number", json!(null)), &json!("")), Value::Null);
        assert_eq!(keep(&f("number", json!(5)), &json!("abc")), Some(json!("abc")));
        assert_eq!(shape(&f("color", json!("")), &json!(" #AABBCC ")), json!("#aabbcc"));
        assert_eq!(keep(&f("text", json!(null)), &json!("")), None, "rien écrit, rien changé");
        assert_eq!(keep(&f("bool", json!(false)), &json!(true)), Some(json!(true)));
        let l = json!({ "type": "list", "fields": [{ "key": "nom", "type": "text" }, { "key": "salon", "type": "channel" }], "value": [{ "_id": "a", "nom": "x", "salon": null }] });
        assert_eq!(keep(&l, &json!([{ "_id": "a", "nom": "x", "salon": "" }])), None);
        assert_eq!(keep(&l, &json!([{ "nom": "y" }])), Some(json!([{ "nom": "y", "salon": null }])));
    }
    #[test]
    fn image_in_a_list() {
        let mut a = App::new(Settings::default(), true, false, false);
        a.cfg = Rc::new(json!({ "sections": [{ "id": "s", "fields": [{ "key": "l", "type": "list", "fields": [{ "key": "img", "type": "image" }], "value": [{ "img": "" }, { "img": "" }] }] }] }));
        let mut o = std::io::Cursor::new(vec![]);
        image::DynamicImage::new_rgb8(4, 4).write_to(&mut o, image::ImageFormat::Png).unwrap();
        a.take_image("s/l/1/img", o.get_ref());
        assert!(a.draft["l"][1]["img"].as_str().unwrap().starts_with("data:image/png") && a.draft["l"][0]["img"] == "");
    }
}
