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
/// `p` et `old` : des brouillons gardés d'une image à l'autre, pour ne pas reprendre de la mémoire à chaque fois.
fn frost(out: &[[f32; 3]], z: f32, w: usize, h: usize, dark: bool, p: &mut Vec<[f32; 3]>, old: &mut Vec<[f32; 3]>, mut px: Vec<Color32>) -> Tex {
    let f = ((4.0 * z).round() as usize).max(2);
    let (tw, th) = (w.div_ceil(f), h.div_ceil(f));
    p.clear();
    p.resize(tw * th, [0.0; 3]);
    for y in 0..th { for x in 0..tw {
        // Un pixel sur deux suffit : le flou lisse le reste.
        let (mut sum, mut n) = ([0.0; 3], 0.0);
        for j in (y * f..((y + 1) * f).min(h)).step_by(2) { for c in out[j * w + x * f..j * w + ((x + 1) * f).min(w)].iter().step_by(2) { for q in 0..3 { sum[q] += c[q]; } n += 1.0; } }
        p[y * tw + x] = sum.map(|v| v / n);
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
    Tex { w: tw, h: th, px, sx: w as f32 / f as f32, sy: h as f32 / f as f32 }
}

#[derive(Clone)]
pub struct Tex { w: usize, h: usize, px: Vec<Color32>, sx: f32, sy: f32 }
#[derive(Default)]
pub struct Paint { pub tex: HashMap<TextureId, Tex>, out: Vec<[f32; 3]>, p: Vec<[f32; 3]>, old: Vec<[f32; 3]>, spare: Vec<Vec<Color32>>, bg_key: u64, bg: Vec<[f32; 3]>, bg_frost: Option<Tex> }
impl Paint {
    pub fn set(&mut self, id: TextureId, d: &ImageDelta) {
        let egui::ImageData::Color(i) = &d.image;
        let [w, h] = i.resolution();
        self.bg_key = 0;
        match d.pos {
            None => { self.tex.insert(id, Tex { w, h, px: i.pixels().to_vec(), sx: w as f32, sy: h as f32 }); }
            Some([x, y]) => if let Some(t) = self.tex.get_mut(&id) { for j in 0..h { for k in 0..w { t.px[(y + j) * t.w + x + k] = i.pixels()[j * w + k]; } } }
        }
    }
    /// L'image est coupée en bandes, partagées entre les cœurs du PC. Le verre a besoin de tout ce qui est dessous : on s'arrête juste avant pour le flouter.
    /// L'image d'avant sert de brouillon : demander des dizaines de Mo au système à chaque fois prenait plus de temps que de peindre.
    pub fn draw(&mut self, z: f32, w: usize, h: usize, list: &[egui::ClippedPrimitive]) -> &[[f32; 3]] {
        let mut out = std::mem::take(&mut self.out);
        out.clear();
        out.resize(w * h, [0.0; 3]);
        let mut back: Option<(TextureId, Tex)> = None;
        let mut ready: Vec<(&egui::Mesh, usize, [i32; 4])> = vec![];
        // Les textures de verre faites depuis la dernière bande : `back` d'abord, puis une par menu ou fenêtre.
        let mut fresh: Option<Tex> = None;
        for c in list {
            let Primitive::Mesh(m) = &c.primitive else { continue };
            let k = c.clip_rect;
            let clip = [(k.min.x * z).round().max(0.0) as i32, (k.min.y * z).round().max(0.0) as i32, (k.max.x * z).round().min(w as f32) as i32, (k.max.y * z).round().min(h as f32) as i32];
            if clip[0] >= clip[2] || clip[1] >= clip[3] { continue; }
            let from = match m.texture_id {
                TextureId::User(n) if n < 2 => {
                    if back.is_none() && fresh.is_none() {
                        // Le fond sous les premières cartes ne bouge presque jamais : on le garde, avec son flou, d'une image à l'autre.
                        let key = sum(&ready, m.texture_id, w, h, z);
                        if key == self.bg_key && self.bg.len() == out.len() && self.bg_frost.is_some() {
                            out.copy_from_slice(&self.bg);
                            back = self.bg_frost.clone().map(|t| (m.texture_id, t));
                        } else {
                            self.fill(&mut out, w, z, &ready, None, None);
                            let px = self.spare.pop().unwrap_or_default();
                            let t = frost(&out, z, w, h, n == 1, &mut self.p, &mut self.old, px);
                            self.bg.clear();
                            self.bg.extend_from_slice(&out);
                            self.bg_frost = Some(t.clone());
                            self.bg_key = key;
                            back = Some((m.texture_id, t));
                        }
                        ready.clear();
                    } else if back.as_ref().is_none_or(|b| b.0 != m.texture_id) {
                        self.fill(&mut out, w, z, &ready, back.as_ref().map(|b| &b.1), fresh.as_ref());
                        ready.clear();
                        let px = back.take().map(|b| b.1.px).or_else(|| self.spare.pop()).unwrap_or_default();
                        back = Some((m.texture_id, frost(&out, z, w, h, n == 1, &mut self.p, &mut self.old, px)));
                    }
                    1
                }
                TextureId::User(n) => {
                    self.fill(&mut out, w, z, &ready, back.as_ref().map(|b| &b.1), fresh.as_ref());
                    ready.clear();
                    let px = fresh.take().map(|t| t.px).or_else(|| self.spare.pop()).unwrap_or_default();
                    fresh = Some(frost(&out, z, w, h, n == 3, &mut self.p, &mut self.old, px));
                    2
                }
                _ => 0,
            };
            ready.push((m, from, clip));
        }
        self.fill(&mut out, w, z, &ready, back.as_ref().map(|b| &b.1), fresh.as_ref());
        // Les tampons du verre resservent à l'image suivante.
        self.spare = back.map(|b| b.1.px).into_iter().chain(fresh.map(|t| t.px)).collect();
        self.out = out;
        &self.out
    }
    fn fill(&self, out: &mut [[f32; 3]], w: usize, z: f32, list: &[(&egui::Mesh, usize, [i32; 4])], back: Option<&Tex>, fresh: Option<&Tex>) {
        if list.is_empty() || w == 0 { return; }
        let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1).min(8);
        let tall = (out.len() / w).div_ceil(cores * 3).max(16);
        let bands = std::sync::Mutex::new(out.chunks_mut(w * tall).enumerate());
        let work = || loop {
            let Some((n, band)) = bands.lock().ok().and_then(|mut b| b.next()) else { return };
            for (m, from, clip) in list {
                let t = match from { 1 => back, 2 => fresh, _ => self.tex.get(&m.texture_id) };
                if let Some(t) = t { paint_mesh(band, w, (n * tall) as i32, z, m, t, *clip); }
            }
        };
        std::thread::scope(|s| { for _ in 1..cores { s.spawn(work); } work(); });
    }
}

/// Une empreinte de ce qui est peint avant le premier verre, pour savoir si le fond a changé.
fn sum(list: &[(&egui::Mesh, usize, [i32; 4])], glass: TextureId, w: usize, h: usize, z: f32) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut s = std::collections::hash_map::DefaultHasher::new();
    (w, h, z.to_bits(), glass).hash(&mut s);
    for (m, _, clip) in list {
        (m.texture_id, clip, m.indices.len()).hash(&mut s);
        m.indices.hash(&mut s);
        for v in &m.vertices { (v.pos.x.to_bits(), v.pos.y.to_bits(), v.uv.x.to_bits(), v.uv.y.to_bits(), v.color.to_array()).hash(&mut s); }
    }
    s.finish().max(1)
}

/// Peint un maillage dans une bande de l'image, qui commence à la ligne `top`.
fn paint_mesh(out: &mut [[f32; 3]], w: usize, top: i32, z: f32, m: &egui::Mesh, t: &Tex, clip: [i32; 4]) {
    let (cy0, cy1) = (clip[1].max(top), clip[3].min(top + (out.len() / w) as i32));
    if cy0 >= cy1 { return; }
    for tri in m.indices.chunks_exact(3) {
        let v = [&m.vertices[tri[0] as usize], &m.vertices[tri[1] as usize], &m.vertices[tri[2] as usize]];
        let p = v.map(|v| (v.pos.x * z, v.pos.y * z));
        let y0 = (p[0].1.min(p[1].1).min(p[2].1).floor() as i32).max(cy0);
        let y1 = (p[0].1.max(p[1].1).max(p[2].1).ceil() as i32).min(cy1);
        if y0 >= y1 { continue; }
        let x0 = (p[0].0.min(p[1].0).min(p[2].0).floor() as i32).max(clip[0]);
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
            if same_uv && same_color {
                let c = [col[0][0] * one[0], col[0][1] * one[1], col[0][2] * one[2]];
                let keep = 1.0 - col[0][3] * one[3] / 255.0;
                if keep <= 0.0 { line.fill(c); } else { for o in line { for n in 0..3 { o[n] = c[n] + o[n] * keep; } } }
                continue;
            }
            let k = all(a as f32 + 0.5, py);
            let mut c = [0, 1, 2, 3].map(|n| mix(k, &|q| col[q][n]));
            let dc = [0, 1, 2, 3].map(|n| mix(step, &|q| col[q][n]));
            let (mut u, mut s) = (mix(k, &|q| v[q].uv.x) * t.sx - 0.5, mix(k, &|q| v[q].uv.y) * t.sy - 0.5);
            let (du, ds) = (mix(step, &|q| v[q].uv.x) * t.sx, mix(step, &|q| v[q].uv.y) * t.sy);
            for o in line {
                let x = if same_uv { one } else { t.at(u, s) };
                let keep = 1.0 - c[3] * x[3] / 255.0;
                for n in 0..3 { o[n] = c[n] * x[n] + o[n] * keep; }
                for n in 0..4 { c[n] += dc[n]; }
                u += du;
                s += ds;
            }
        }
    }
}
impl Tex {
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

/// Les pixels en 0x00RRGGBB, pour Windows.
/// Remplit `to` sans reprendre de mémoire quand la taille ne change pas.
pub fn bgra(px: &[[f32; 3]], to: &mut Vec<u32>) {
    to.clear();
    to.extend(px.iter().map(|p| { let c = |x: f32| x.clamp(0.0, 255.0) as u32; c(p[0]) << 16 | c(p[1]) << 8 | c(p[2]) }));
}
