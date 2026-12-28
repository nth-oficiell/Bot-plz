//! Peint l'appli sans carte graphique : chaque triangle d'egui est rempli à la main.
//! Assez rapide pour une fenêtre qui ne se redessine que quand quelque chose bouge, et marche partout (Wine compris).
use egui::{epaint::{ImageDelta, Primitive}, Color32, TextureId};
use std::collections::HashMap;

// ---- Le verre : une image floue de ce qui est déjà peint, à la place d'une texture.
/// `fresh` : flou refait à ce moment-là (menus, fenêtres). Sinon, celui du fond, fait une fois par image pour toutes les cartes.
pub fn under(dark: bool, fresh: bool) -> TextureId { TextureId::User(dark as u64 + 2 * fresh as u64) }
/// La couleur du verre selon ce qu'il y a dessous : plus vive, mais jamais assez claire (ou sombre) pour gêner le texte.
pub fn tint(c: [f32; 3], dark: bool) -> [f32; 3] {
    let l = 0.30 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    let c = c.map(|x| (l + (x - l) * 1.45).clamp(0.0, 255.0));
    // Le clair est le même calcul que le sombre, à l'envers.
    let c = if dark { c } else { c.map(|x| 255.0 - x) };
    let max = if dark { 60.0 } else { 50.0 };
    let l = (0.2126 * c[0] * c[0] + 0.7152 * c[1] * c[1] + 0.0722 * c[2] * c[2]).sqrt().max(0.01);
    let z = max * (1.0 - (-l / max).exp()) / l;
    let c = c.map(|x| (x * z).min(150.0));
    if dark { [c[0] + 5.0, c[1] + 4.0, c[2] + 11.0] } else { c.map(|x| 255.0 - x) }
}
/// Un point de l'écran, dans l'ordre de Windows : bleu, vert, rouge, rien.
pub type Dot = [u8; 4];
/// `p` et `old` : des brouillons gardés d'une image à l'autre, pour ne pas reprendre de la mémoire à chaque fois.
fn frost(out: &[Dot], z: f32, w: usize, h: usize, dark: bool, p: &mut Vec<[f32; 3]>, old: &mut Vec<[f32; 3]>, mut px: Vec<Color32>) -> Tex {
    let f = ((4.0 * z).round() as usize).max(2);
    let (tw, th) = (w.div_ceil(f), h.div_ceil(f));
    p.clear();
    p.resize(tw * th, [0.0; 3]);
    for y in 0..th { for x in 0..tw {
        // Un pixel sur deux suffit : le flou lisse le reste.
        let (mut sum, mut n) = ([0u32; 3], 0u32);
        for j in (y * f..((y + 1) * f).min(h)).step_by(2) { for c in out[j * w + x * f..j * w + ((x + 1) * f).min(w)].iter().step_by(2) { for q in 0..3 { sum[q] += c[2 - q] as u32; } n += 1; } }
        p[y * tw + x] = sum.map(|v| v as f32 / n as f32);
    } }
    const R: i32 = 2;
    for _ in 0..3 { for across in [true, false] {
        old.clear();
        old.extend_from_slice(p);
        let (len, lines) = if across { (tw, th) } else { (th, tw) };
        let at = |l: usize, k: i32| { let k = k.clamp(0, len as i32 - 1) as usize; if across { l * tw + k } else { k * tw + l } };
        for l in 0..lines { for k in 0..len as i32 {
            let mut sum = [0.0; 3];
            for d in -R..=R { let c = old[at(l, k + d)]; for q in 0..3 { sum[q] += c[q]; } }
            p[at(l, k)] = sum.map(|x| x / (2 * R + 1) as f32);
        } }
    } }
    px.clear();
    px.extend(p.iter().map(|&c| { let c = tint(c, dark).map(|x| x.round() as u8); Color32::from_rgb(c[0], c[1], c[2]) }));
    Tex { w: tw, h: th, px, sx: w as f32 / f as f32, sy: h as f32 / f as f32, wide: vec![] }
}

/// `wide` : la même image déjà agrandie à la taille de l'écran. Sous une carte, il suffit alors de la recopier.
#[derive(Clone)]
pub struct Tex { w: usize, h: usize, px: Vec<Color32>, sx: f32, sy: f32, wide: Vec<Dot> }

/// Un morceau d'écran en pixels : gauche, haut, droite, bas.
pub type Zone = [i32; 4];
fn empty(r: Zone) -> bool { r[0] >= r[2] || r[1] >= r[3] }
fn cross(a: Zone, b: Zone) -> Zone { [a[0].max(b[0]), a[1].max(b[1]), a[2].min(b[2]), a[3].min(b[3])] }
fn join(a: Zone, b: Zone) -> Zone { if empty(a) { b } else if empty(b) { a } else { [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])] } }

/// Un maillage à peindre, et la partie de l'écran où il a le droit de le faire.
struct Part { clip: Zone, mesh: egui::Mesh }
impl Part {
    /// La place que prennent ces triangles.
    fn zone(&self, tris: std::ops::Range<usize>, z: f32) -> Zone {
        let mut r = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
        for &i in &self.mesh.indices[tris.start * 3..tris.end * 3] {
            let p = self.mesh.vertices[i as usize].pos;
            r = [r[0].min(p.x * z), r[1].min(p.y * z), r[2].max(p.x * z), r[3].max(p.y * z)];
        }
        if r[0] > r[2] { return [0; 4]; }
        cross([r[0].floor() as i32 - 1, r[1].floor() as i32 - 1, r[2].ceil() as i32 + 1, r[3].ceil() as i32 + 1], self.clip)
    }
    fn all(&self, z: f32) -> Zone { self.zone(0..self.mesh.indices.len() / 3, z) }
    fn same(&self, o: &Part) -> bool { self.clip == o.clip && self.mesh == o.mesh }
    /// Ce qui a bougé entre deux versions du même maillage.
    fn moved(&self, o: &Part, z: f32) -> Zone {
        if self.clip != o.clip || self.mesh.texture_id != o.mesh.texture_id { return join(self.all(z), o.all(z)); }
        let (n, m) = (self.mesh.indices.len() / 3, o.mesh.indices.len() / 3);
        let eq = |i: usize, j: usize| (0..3).all(|k| self.mesh.vertices[self.mesh.indices[i * 3 + k] as usize] == o.mesh.vertices[o.mesh.indices[j * 3 + k] as usize]);
        if n == m { return (0..n).filter(|&i| !eq(i, i)).fold([0; 4], |r, i| join(r, join(self.zone(i..i + 1, z), o.zone(i..i + 1, z)))); }
        let least = n.min(m);
        let head = (0..least).take_while(|&i| eq(i, i)).count();
        let tail = (0..least - head).take_while(|&i| eq(n - 1 - i, m - 1 - i)).count();
        join(self.zone(head..n - tail, z), o.zone(head..m - tail, z))
    }
}

/// Un verre : fait juste avant de peindre `list[at]`, avec tout ce qui est dessous.
struct Pane { at: usize, dark: bool, tex: Tex }

#[derive(Default)]
pub struct Paint { pub tex: HashMap<TextureId, Tex>, out: Vec<Dot>, bg: Vec<Dot>, list: Vec<Part>, panes: Vec<Pane>, view: (usize, usize, u32), stale: bool, p: Vec<[f32; 3]>, old: Vec<[f32; 3]>, spare: Vec<Vec<Color32>>, large: Vec<Dot> }
impl Paint {
    pub fn set(&mut self, id: TextureId, d: &ImageDelta) {
        let egui::ImageData::Color(i) = &d.image;
        let [w, h] = i.resolution();
        match d.pos {
            // Une photo qui arrive n'oblige à tout repeindre que si elle est déjà à l'écran.
            None => { self.stale |= self.tex.contains_key(&id) || self.list.iter().any(|c| c.mesh.texture_id == id); self.tex.insert(id, Tex { w, h, px: i.pixels().to_vec(), sx: w as f32, sy: h as f32, wide: vec![] }); }
            // De nouvelles lettres, rangées dans un coin encore vide : ce qui est à l'écran ne change pas.
            Some([x, y]) => if let Some(t) = self.tex.get_mut(&id) { for j in 0..h { for k in 0..w { t.px[(y + j) * t.w + x + k] = i.pixels()[j * w + k]; } } }
        }
    }
    /// L'image entière, telle qu'elle est après le dernier `draw`.
    pub fn image(&self) -> &[Dot] { &self.out }

    /// Met l'image à jour et dit quelle partie a changé : on compare avec la fois d'avant, et on ne repeint que ça.
    /// Bouger la souris ou écrire une lettre ne touche qu'un petit coin ; tout repeindre à chaque fois faisait ramer l'appli en grand.
    pub fn draw(&mut self, z: f32, w: usize, h: usize, list: Vec<egui::ClippedPrimitive>) -> Option<Zone> {
        let screen = [0, 0, w as i32, h as i32];
        let list: Vec<Part> = list.into_iter().filter_map(|c| {
            let Primitive::Mesh(mesh) = c.primitive else { return None };
            let k = c.clip_rect;
            let clip = cross([(k.min.x * z).round() as i32, (k.min.y * z).round() as i32, (k.max.x * z).round() as i32, (k.max.y * z).round() as i32], screen);
            (!empty(clip) && !mesh.indices.is_empty()).then_some(Part { clip, mesh })
        }).collect();
        // Quel verre pour quel maillage : celui du fond sert à toutes les cartes, un menu ou une fenêtre a le sien.
        let (mut need, mut from): (Vec<(usize, bool)>, Vec<Option<usize>>) = (vec![], vec![]);
        let mut back: Option<(TextureId, usize)> = None;
        for (at, c) in list.iter().enumerate() {
            from.push(match c.mesh.texture_id {
                TextureId::User(n) if n < 2 && back.is_some_and(|b| b.0 == c.mesh.texture_id) => back.map(|b| b.1),
                TextureId::User(n) => { need.push((at, n % 2 == 1)); if n < 2 { back = Some((c.mesh.texture_id, need.len() - 1)); } Some(need.len() - 1) }
                _ => None,
            });
        }

        let view = (w, h, z.to_bits());
        let whole = std::mem::take(&mut self.stale) || view != self.view || self.out.len() != w * h;
        let old = std::mem::replace(&mut self.list, list);
        let list = &self.list;
        // Le premier maillage différent, et la zone de tout ce qui a changé.
        let (first, zone) = if whole { (0, screen) } else if old.len() == list.len() {
            let diff: Vec<usize> = (0..list.len()).filter(|&i| !list[i].same(&old[i])).collect();
            let Some(&first) = diff.first() else { return None };
            (first, diff.iter().fold([0; 4], |r, &i| join(r, list[i].moved(&old[i], z))))
        } else {
            let least = old.len().min(list.len());
            let head = (0..least).take_while(|&i| list[i].same(&old[i])).count();
            let tail = (0..least - head).take_while(|&i| list[list.len() - 1 - i].same(&old[old.len() - 1 - i])).count();
            (head, list[head..list.len() - tail].iter().chain(&old[head..old.len() - tail]).fold([0; 4], |r, c| join(r, c.all(z))))
        };
        self.view = view;
        let mut out = std::mem::take(&mut self.out);
        // Les verres faits avant le premier changement sont encore bons.
        let kept = if whole { 0 } else { self.panes.iter().zip(&need).take_while(|(p, n)| p.at == n.0 && p.dark == n.1 && p.at <= first).count() };
        for p in self.panes.drain(kept..) { self.spare.push(p.tex.px); if !p.tex.wide.is_empty() { self.large = p.tex.wide; } }
        self.spare.truncate(4);

        let done = if kept == need.len() && !whole && (need.is_empty() || kept > 0) {
            // Seulement la zone : le fond gardé (s'il y a du verre), puis tout ce qui passe par-dessus.
            let start = need.first().map_or(0, |n| n.0);
            if !empty(zone) {
                let (a, b) = (zone[0] as usize, zone[2] as usize);
                for y in zone[1] as usize..zone[3] as usize { let l = y * w + a..y * w + b; if need.is_empty() { out[l].fill([0; 4]); } else { out[l.clone()].copy_from_slice(&self.bg[l]); } }
                self.fill(&mut out, w, z, start, list.len(), &from, zone);
            }
            zone
        } else {
            let mut at = 0;
            if kept > 0 { out.copy_from_slice(&self.bg); at = need[0].0; } else { out.clear(); out.resize(w * h, [0; 4]); }
            for (n, &(to, dark)) in need.iter().enumerate() {
                if n > 0 || kept == 0 { self.fill(&mut out, w, z, at, to, &from, screen); }
                at = to;
                if n < kept { continue; }
                let px = self.spare.pop().unwrap_or_default();
                let mut tex = frost(&out, z, w, h, dark, &mut self.p, &mut self.old, px);
                if n == 0 { tex.widen(w, h, std::mem::take(&mut self.large)); }
                self.panes.push(Pane { at: to, dark, tex });
                // Le fond sous les premières cartes ne bouge presque jamais : on le garde.
                if n == 0 { self.bg.clear(); self.bg.extend_from_slice(&out); }
            }
            self.fill(&mut out, w, z, at, self.list.len(), &from, screen);
            screen
        };
        self.out = out;
        (!empty(done)).then_some(done)
    }
    /// L'image est coupée en bandes, partagées entre les cœurs du PC.
    fn fill(&self, out: &mut [Dot], w: usize, z: f32, a: usize, b: usize, from: &[Option<usize>], zone: Zone) {
        let todo: Vec<(&egui::Mesh, &Tex, Zone)> = (a..b).filter_map(|i| {
            let c = &self.list[i];
            let clip = cross(c.clip, zone);
            let t = match from[i] { Some(n) => &self.panes[n].tex, None => self.tex.get(&c.mesh.texture_id)? };
            (!empty(clip)).then_some((&c.mesh, t, clip))
        }).collect();
        if todo.is_empty() || w == 0 { return; }
        let (top, rows) = (zone[1] as usize, (zone[3] - zone[1]) as usize);
        let out = &mut out[top * w..(top + rows) * w];
        // Un petit coin va plus vite sans réveiller les autres cœurs.
        let small = rows * ((zone[2] - zone[0]) as usize) < 40_000;
        share(out, w, small, |y, band| for (m, t, clip) in &todo { paint_mesh(band, w, (top + y) as i32, z, m, t, *clip); });
    }
}

/// Partage des lignes entre les cœurs du PC : `job(première ligne, lignes)`.
fn share(out: &mut [Dot], w: usize, alone: bool, job: impl Fn(usize, &mut [Dot]) + Sync) {
    if alone { return job(0, out); }
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1).min(8);
    let tall = (out.len() / w).div_ceil(cores * 3).max(16);
    let bands = std::sync::Mutex::new(out.chunks_mut(w * tall).enumerate());
    let work = || loop {
        let Some((n, band)) = bands.lock().ok().and_then(|mut b| b.next()) else { return };
        job(n * tall, band);
    };
    std::thread::scope(|s| { for _ in 1..cores { s.spawn(work); } work(); });
}

/// Peint un maillage dans une bande de l'image, qui commence à la ligne `top`.
fn paint_mesh(out: &mut [Dot], w: usize, top: i32, z: f32, m: &egui::Mesh, t: &Tex, clip: [i32; 4]) {
    let (cy0, cy1) = (clip[1].max(top), clip[3].min(top + (out.len() / w) as i32));
    if cy0 >= cy1 { return; }
    for tri in m.indices.chunks_exact(3) {
        let v = [&m.vertices[tri[0] as usize], &m.vertices[tri[1] as usize], &m.vertices[tri[2] as usize]];
        let p = v.map(|v| (v.pos.x * z, v.pos.y * z));
        let y0 = (p[0].1.min(p[1].1).min(p[2].1).floor() as i32).max(cy0);
        let y1 = (p[0].1.max(p[1].1).max(p[2].1).ceil() as i32).min(cy1);
        if y0 >= y1 { continue; }
        let left = p[0].0.min(p[1].0).min(p[2].0).floor() as i32;
        let x0 = left.max(clip[0]);
        let x1 = (p[0].0.max(p[1].0).max(p[2].0).ceil() as i32).min(clip[2]);
        if x0 >= x1 { continue; }
        let area = (p[1].0 - p[0].0) * (p[2].1 - p[0].1) - (p[1].1 - p[0].1) * (p[2].0 - p[0].0);
        if area.abs() < 1e-6 { continue; }
        let col = v.map(|v| v.color.to_array().map(|x| x as f32));
        if col.iter().all(|c| c[3] == 0.0 && c[0] == 0.0 && c[1] == 0.0 && c[2] == 0.0) { continue; }
        // Une arête commune à deux triangles n'est peinte qu'une fois.
        let side = area.signum();
        let edge = |a: (f32, f32), b: (f32, f32)| { let (dx, dy) = ((b.0 - a.0) * side, (b.1 - a.1) * side); dy < 0.0 || dy == 0.0 && dx > 0.0 };
        let own = [edge(p[1], p[2]), edge(p[2], p[0]), edge(p[0], p[1])];
        let e = |a: (f32, f32), b: (f32, f32), x: f32, y: f32| ((b.0 - a.0) * (y - a.1) - (b.1 - a.1) * (x - a.0)) / area;
        let all = |x: f32, y: f32| [e(p[1], p[2], x, y), e(p[2], p[0], x, y), e(p[0], p[1], x, y)];
        // De combien chaque poids change quand on avance d'un pixel.
        let step = [-(p[2].1 - p[1].1) / area, -(p[0].1 - p[2].1) / area, -(p[1].1 - p[0].1) / area];
        let same_uv = v[0].uv == v[1].uv && v[1].uv == v[2].uv;
        let same_color = v[0].color == v[1].color && v[1].color == v[2].color;
        // Du verre tel quel, chaque point à sa place : le milieu des cartes.
        let flat = !t.wide.is_empty() && v.iter().zip(&p).all(|(v, p)| v.color == Color32::WHITE && (v.uv.x * w as f32 - p.0).abs() < 0.05 && (v.uv.y * (t.wide.len() / w) as f32 - p.1).abs() < 0.05);
        let one = if same_uv { t.at(v[0].uv.x * t.sx - 0.5, v[0].uv.y * t.sy - 0.5) } else { [0.0; 4] };
        let mix = |k: [f32; 3], f: &dyn Fn(usize) -> f32| k[0] * f(0) + k[1] * f(1) + k[2] * f(2);
        for y in y0..y1 {
            let py = y as f32 + 0.5;
            // Le morceau de ligne dans le triangle : calculé, puis ajusté au pixel près.
            let k = all(x0 as f32 + 0.5, py);
            let (mut a, mut b) = (x0 as f32, x1 as f32);
            for q in 0..3 {
                if step[q] > 0.0 { a = a.max(x0 as f32 - k[q] / step[q] - 1.0); } else if step[q] < 0.0 { b = b.min(x0 as f32 - k[q] / step[q] + 2.0); } else if k[q] < 0.0 { b = a; }
            }
            let (mut a, mut b) = (a as i32, b.ceil().min(x1 as f32) as i32);
            let out_of = |x: i32| { let k = all(x as f32 + 0.5, py); (0..3).any(|q| k[q] < 0.0 || k[q] == 0.0 && !own[q]) };
            while a < b && out_of(a) { a += 1; }
            while a < b && out_of(b - 1) { b -= 1; }
            if a >= b { continue; }
            let line = (y - top) as usize * w;
            let line = &mut out[line + a as usize..line + b as usize];
            if flat { let l = y as usize * w; line.copy_from_slice(&t.wide[l + a as usize..l + b as usize]); continue; }
            if same_uv && same_color {
                let keep = 1.0 - col[0][3] * one[3] / 255.0;
                if keep <= 0.0 { line.fill([(col[0][2] * one[2] + 0.5) as u8, (col[0][1] * one[1] + 0.5) as u8, (col[0][0] * one[0] + 0.5) as u8, 0]); continue; }
                // En nombres entiers : la même chose, plusieurs pixels à la fois.
                let (c, keep) = ([2, 1, 0].map(|n| (col[0][n] * one[n] * 65536.0) as u32 + 32768), (keep * 65536.0) as u32);
                for o in line { for n in 0..3 { o[n] = ((c[n] + o[n] as u32 * keep) >> 16).min(255) as u8; } }
                continue;
            }
            // Compté depuis le bord du triangle, jamais depuis la coupe : une partie repeinte donne exactement les mêmes couleurs.
            let k = all(left as f32 + 0.5, py);
            let c0 = [0, 1, 2, 3].map(|n| mix(k, &|q| col[q][n]));
            let dc = [0, 1, 2, 3].map(|n| mix(step, &|q| col[q][n]));
            let (u0, s0) = (mix(k, &|q| v[q].uv.x) * t.sx - 0.5, mix(k, &|q| v[q].uv.y) * t.sy - 0.5);
            let (du, ds) = (mix(step, &|q| v[q].uv.x) * t.sx, mix(step, &|q| v[q].uv.y) * t.sy);
            for (i, o) in line.iter_mut().enumerate() {
                let far = (a - left) as f32 + i as f32;
                let x = if same_uv { one } else { t.at(u0 + du * far, s0 + ds * far) };
                let c = [0, 1, 2, 3].map(|n| c0[n] + dc[n] * far);
                let keep = 1.0 - c[3] * x[3] / 255.0;
                for n in 0..3 { o[2 - n] = (c[n] * x[n] + o[2 - n] as f32 * keep + 0.5) as u8; }
            }
        }
    }
}
impl Tex {
    fn widen(&mut self, w: usize, h: usize, mut to: Vec<Dot>) {
        to.resize(w * h, [0; 4]);
        let (kx, ky) = (self.sx / w as f32, self.sy / h as f32);
        share(&mut to, w, false, |y, band| for (j, line) in band.chunks_mut(w).enumerate() {
            let v = ((y + j) as f32 + 0.5) * ky - 0.5;
            for (i, o) in line.iter_mut().enumerate() { let c = self.at((i as f32 + 0.5) * kx - 0.5, v).map(|x| (x * 255.0 + 0.5) as u8); *o = [c[2], c[1], c[0], 0]; }
        });
        self.wide = to;
    }
    /// La couleur entre quatre pixels, de 0 à 1.
    #[inline(always)]
    fn at(&self, u: f32, v: f32) -> [f32; 4] {
        let (u, v) = (u.clamp(0.0, self.w as f32 - 1.0), v.clamp(0.0, self.h as f32 - 1.0));
        let (i, j) = (u as usize, v as usize);
        let (fu, fv) = (u - i as f32, v - j as f32);
        let (i1, j1) = ((i + 1).min(self.w - 1), (j + 1).min(self.h - 1) * self.w);
        let j = j * self.w;
        let (a, b, c, d) = (self.px[j + i].to_array(), self.px[j + i1].to_array(), self.px[j1 + i].to_array(), self.px[j1 + i1].to_array());
        let (wa, wb, wc, wd) = ((1.0 - fu) * (1.0 - fv) / 255.0, fu * (1.0 - fv) / 255.0, (1.0 - fu) * fv / 255.0, fu * fv / 255.0);
        [0, 1, 2, 3].map(|n| a[n] as f32 * wa + b[n] as f32 * wb + c[n] as f32 * wc + d[n] as f32 * wd)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use egui::{epaint::Vertex, pos2, Mesh, Rect};

    fn quad(m: &mut Mesh, r: [f32; 4], c: Color32) {
        let r = Rect::from_min_max(pos2(r[0], r[1]), pos2(r[2], r[3]));
        let n = m.vertices.len() as u32;
        for (p, uv) in [(r.left_top(), pos2(0.0, 0.0)), (r.right_top(), pos2(1.0, 0.0)), (r.left_bottom(), pos2(0.0, 1.0)), (r.right_bottom(), pos2(1.0, 1.0))] { m.vertices.push(Vertex { pos: p, uv, color: c }); }
        m.indices.extend([n, n + 1, n + 2, n + 2, n + 1, n + 3]);
    }
    fn part(t: TextureId, clip: [f32; 4], all: &[([f32; 4], Color32)]) -> egui::ClippedPrimitive {
        let mut m = Mesh::with_texture(t);
        for (r, c) in all { quad(&mut m, *r, *c); }
        egui::ClippedPrimitive { clip_rect: Rect::from_min_max(pos2(clip[0], clip[1]), pos2(clip[2], clip[3])), primitive: Primitive::Mesh(m) }
    }

    /// Repeindre seulement ce qui change donne exactement la même image que tout repeindre.
    #[test]
    fn une_partie_repeinte_est_identique() {
        let tex = ImageDelta::full(egui::ColorImage::new([2, 2], vec![Color32::WHITE, Color32::from_rgb(200, 90, 30), Color32::from_rgb(20, 90, 230), Color32::from_rgba_unmultiplied(90, 200, 60, 120)]), egui::TextureOptions::LINEAR);
        let (img, all) = (TextureId::Managed(0), [0.0, 0.0, 320.0, 240.0]);
        let mut seed = 7u32;
        let mut dice = |n: u32| { seed = seed.wrapping_mul(1664525).wrapping_add(1013904223); (seed >> 8) % n };
        let mut kept = Paint::default();
        kept.set(img, &tex);
        let (mut partial, mut nothing) = (0, 0);
        let mut hot = 0;
        for turn in 0..160 {
            if turn % 3 != 0 { hot = dice(12); }
            let bg = Color32::from_rgb(30, 20 + (turn / 40) as u8 * 30, 60);
            let rows: Vec<_> = (0..12).filter(|i| turn % 7 != 0 || *i != 5).map(|i| ([20.3, 10.0 + 18.0 * i as f32, 150.6, 24.5 + 18.0 * i as f32], if i == hot { Color32::from_rgba_unmultiplied(255, 255, 255, 90) } else { Color32::from_rgb(90, 40, 160) })).collect();
            let mut list = vec![part(img, all, &[(all, bg)]), part(under(true, false), all, &[([10.0, 5.0, 170.0, 230.0], Color32::WHITE)]), part(img, [0.0, 0.0, 160.0, 200.0], &rows)];
            if turn % 5 == 0 { list.push(part(under(true, true), all, &[([100.0, 60.0, 260.0, 180.0], Color32::from_white_alpha(220))])); list.push(part(img, all, &[([120.0, 80.0, 130.0 + hot as f32 * 5.0, 90.0], Color32::RED)])); }
            let before = kept.image().to_vec();
            let zone = kept.draw(1.25, 400, 300, list.clone());
            let mut clean = Paint::default();
            clean.set(img, &tex);
            clean.draw(1.25, 400, 300, list);
            assert!(kept.image() == clean.image(), "image {turn}");
            let z = zone.unwrap_or([0; 4]);
            if !before.is_empty() { for (i, (a, b)) in before.iter().zip(kept.image()).enumerate() { let (x, y) = ((i % 400) as i32, (i / 400) as i32); assert!(a == b || x >= z[0] && x < z[2] && y >= z[1] && y < z[3], "image {turn} : {x},{y} change hors de la zone"); } }
            match zone { None => nothing += 1, Some(z) if (z[2] - z[0]) * (z[3] - z[1]) < 400 * 300 / 2 => partial += 1, _ => {} }
        }
        assert!(partial > 60 && nothing > 10, "{partial} partielles, {nothing} sans rien");
    }
}
