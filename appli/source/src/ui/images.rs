//! Les images : photos des bots, bannières, images choisies pour un réglage.
use egui::ColorImage;
use image::{imageops::FilterType, DynamicImage, GenericImageView, ImageFormat, ImageReader, Limits};
use std::io::Cursor;

/// Une image piégée ne doit pas remplir la mémoire.
fn open(bytes: &[u8]) -> Option<(DynamicImage, ImageFormat)> {
    let mut r = ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let f = r.format()?;
    let mut l = Limits::default();
    l.max_image_width = Some(8192);
    l.max_image_height = Some(8192);
    l.max_alloc = Some(256 << 20);
    r.limits(l);
    Some((r.decode().ok()?, f))
}
/// Prête à dessiner, `max` pixels de côté au plus.
pub fn decode(bytes: &[u8], max: u32) -> Option<ColorImage> {
    let (mut i, _) = open(bytes)?;
    let (w, h) = i.dimensions();
    if w > max || h > max { i = i.resize(max, max, FilterType::Triangle); }
    let p = i.to_rgba8();
    Some(ColorImage::from_rgba_unmultiplied([p.width() as usize, p.height() as usize], &p))
}

/// Prépare une image avant l'envoi, comme le site : 512 au carré, ou 1360 de large pour une bannière. Un GIF garde son animation.
pub fn prepare(bytes: &[u8], banner: bool) -> Result<String, String> {
    let (i, f) = open(bytes).ok_or("Choisis une image PNG, JPG, GIF ou WebP.")?;
    let mut out = Cursor::new(vec![]);
    if f == ImageFormat::Gif {
        if bytes.len() > 2 << 20 { return Err("Ce GIF est trop lourd, 2 Mo maximum.".into()); }
        return Ok(format!("data:image/gif;base64,{}", b64(bytes)));
    }
    let (w, h) = i.dimensions();
    if banner {
        let i = if w > 1360 || h > 1360 { i.resize(1360, 1360, FilterType::Lanczos3) } else { i };
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90).encode_image(&i.to_rgb8()).map_err(|_| "Image illisible.")?;
        return Ok(format!("data:image/jpeg;base64,{}", b64(out.get_ref())));
    }
    let side = w.min(h);
    let mut i = i.crop_imm((w - side) / 2, (h - side) / 2, side, side);
    if side > 512 { i = i.resize_exact(512, 512, FilterType::Lanczos3); }
    i.write_to(&mut out, ImageFormat::Png).map_err(|_| "Image illisible.")?;
    Ok(format!("data:image/png;base64,{}", b64(out.get_ref())))
}

const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub fn b64(b: &[u8]) -> String {
    let mut o = String::with_capacity(b.len().div_ceil(3) * 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for k in 0..4 { o.push(if k <= c.len() { ABC[(n >> (18 - 6 * k) & 63) as usize] as char } else { '=' }); }
    }
    o
}
pub fn unb64(t: &str) -> Option<Vec<u8>> {
    let mut o = Vec::with_capacity(t.len() / 4 * 3);
    let (mut n, mut bits) = (0u32, 0);
    for c in t.bytes().filter(|c| !c.is_ascii_whitespace()) {
        if c == b'=' { break; }
        n = n << 6 | ABC.iter().position(|x| *x == c)? as u32;
        bits += 6;
        if bits >= 8 { bits -= 8; o.push((n >> bits) as u8); n &= (1 << bits) - 1; }
    }
    Some(o)
}
/// Le contenu d'une adresse « data: ».
pub fn data_url(u: &str) -> Option<Vec<u8>> { u.strip_prefix("data:image/")?.split_once(";base64,").and_then(|(_, b)| unb64(b)) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn base64() {
        for t in ["", "a", "ab", "abc", "Glow Bots"] { assert_eq!(unb64(&b64(t.as_bytes())).unwrap(), t.as_bytes()); }
        assert_eq!(b64(b"ab"), "YWI=");
        assert!(unb64("a*b").is_none());
    }
    #[test]
    fn shapes() {
        let png = |w, h| { let mut o = Cursor::new(vec![]); DynamicImage::new_rgb8(w, h).write_to(&mut o, ImageFormat::Png).unwrap(); o.into_inner() };
        let u = prepare(&png(900, 600), false).unwrap();
        assert_eq!(decode(&data_url(&u).unwrap(), 4000).unwrap().resolution(), [512, 512]);
        let u = prepare(&png(2720, 1000), true).unwrap();
        assert!(u.starts_with("data:image/jpeg"));
        assert_eq!(decode(&data_url(&u).unwrap(), 4000).unwrap().resolution(), [1360, 500]);
        assert_eq!(decode(&png(900, 600), 96).unwrap().resolution(), [96, 64]);
        assert!(prepare(b"pas une image", false).is_err());
    }
}
