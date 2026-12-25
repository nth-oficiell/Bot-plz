//! Glow Bots, l'appli Windows. Ce qui ne touche pas à Windows est ici, pour être testé partout avec `cargo test`.
pub mod app;
#[cfg(windows)]
pub mod win;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const PANEL: &str = "http://195.123.189.238:25646";
pub mod ui;
