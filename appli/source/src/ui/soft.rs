//! Peint l'appli sans carte graphique : chaque triangle d'egui est rempli à la main.
//! Assez rapide pour une fenêtre qui ne se redessine que quand quelque chose bouge, et marche partout (Wine compris).
use egui::{epaint::{ImageDelta, Primitive}, Color32, TextureId};
use std::collections::HashMap;

pub struct Tex { w: usize, h: usize, px: Vec<Color32> }
#[derive(Default)]
pub struct Paint { pub tex: HashMap<TextureId, Tex> }
impl Paint {
    pub fn set(&mut self, id: TextureId, d: &ImageDelta) {
        let egui::ImageData::Color(i) = &d.image;
        let [w, h] = i.resolution();
        match d.pos {
            None => { self.tex.insert(id, Tex { w, h, px: i.pixels().to_vec() }); }
            Some([x, y]) => if let Some(t) = self.tex.get_mut(&id) { for j in 0..h { for k in 0..w { t.px[(y + j) * t.w + x + k] = i.pixels()[j * w + k]; } } }
        }
    }
    pub fn draw(&self, z: f32, w: usize, h: usize, list: &[egui::ClippedPrimitive]) -> Vec<[f32; 3]> {
        let mut out = vec![[0.0f32; 3]; w * h];
        for c in list {
            let Primitive::Mesh(m) = &c.primitive else { continue };
            let Some(t) = self.tex.get(&m.texture_id) else { continue };
            let (cx0, cy0, cx1, cy1) = ((c.clip_rect.min.x * z).round().max(0.0) as i32, (c.clip_rect.min.y * z).round().max(0.0) as i32, (c.clip_rect.max.x * z).round().min(w as f32) as i32, (c.clip_rect.max.y * z).round().min(h as f32) as i32);
            for tri in m.indices.chunks_exact(3) {
                let v = [&m.vertices[tri[0] as usize], &m.vertices[tri[1] as usize], &m.vertices[tri[2] as usize]];
                let p = v.map(|v| (v.pos.x * z, v.pos.y * z));
                let area = (p[1].0 - p[0].0) * (p[2].1 - p[0].1) - (p[1].1 - p[0].1) * (p[2].0 - p[0].0);
                if area.abs() < 1e-6 { continue; }
                let (x0, x1) = (p.iter().map(|p| p.0).fold(f32::MAX, f32::min).floor() as i32, p.iter().map(|p| p.0).fold(f32::MIN, f32::max).ceil() as i32);
                let (y0, y1) = (p.iter().map(|p| p.1).fold(f32::MAX, f32::min).floor() as i32, p.iter().map(|p| p.1).fold(f32::MIN, f32::max).ceil() as i32);
                let col = v.map(|v| v.color.to_array().map(|x| x as f32));
                // Une arête commune à deux triangles n'est peinte qu'une fois.
                let edge = |a: (f32, f32), b: (f32, f32)| { let (dx, dy) = ((b.0 - a.0) * area.signum(), (b.1 - a.1) * area.signum()); dy < 0.0 || dy == 0.0 && dx > 0.0 };
                let own = [edge(p[1], p[2]), edge(p[2], p[0]), edge(p[0], p[1])];
                for y in y0.max(cy0)..y1.min(cy1) { for x in x0.max(cx0)..x1.min(cx1) {
                    let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
                    let e = |a: (f32, f32), b: (f32, f32)| ((b.0 - a.0) * (py - a.1) - (b.1 - a.1) * (px - a.0)) / area;
                    let k = [e(p[1], p[2]), e(p[2], p[0]), e(p[0], p[1])];
                    if (0..3).any(|q| k[q] < 0.0 || k[q] == 0.0 && !own[q]) { continue; }
                    let mix = |f: &dyn Fn(usize) -> f32| k[0] * f(0) + k[1] * f(1) + k[2] * f(2);
                    let (u, vv) = ((mix(&|q| v[q].uv.x) * t.w as f32 - 0.5).clamp(0.0, t.w as f32 - 1.0), (mix(&|q| v[q].uv.y) * t.h as f32 - 0.5).clamp(0.0, t.h as f32 - 1.0));
                    let (i, j) = (u as usize, vv as usize);
                    let (fu, fv) = (u - i as f32, vv - j as f32);
                    let (i1, j1) = ((i + 1).min(t.w - 1), (j + 1).min(t.h - 1));
                    let s = [t.px[j * t.w + i], t.px[j * t.w + i1], t.px[j1 * t.w + i], t.px[j1 * t.w + i1]].map(|c| c.to_array());
                    let tx = |n: usize| ((s[0][n] as f32 * (1.0 - fu) + s[1][n] as f32 * fu) * (1.0 - fv) + (s[2][n] as f32 * (1.0 - fu) + s[3][n] as f32 * fu) * fv) / 255.0;
                    let a = mix(&|q| col[q][3]) * tx(3) / 255.0;
                    let o = &mut out[y as usize * w + x as usize];
                    for n in 0..3 { o[n] = mix(&|q| col[q][n]) * tx(n) + o[n] * (1.0 - a); }
                } }
            }
        }
        out
    }
}


/// Les pixels en 0x00RRGGBB, pour Windows.
pub fn bgra(px: &[[f32; 3]]) -> Vec<u32> {
    px.iter().map(|p| { let c = |x: f32| x.clamp(0.0, 255.0) as u32; c(p[0]) << 16 | c(p[1]) << 8 | c(p[2]) }).collect()
}
