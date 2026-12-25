use std::{env, fs, path::PathBuf, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=res");
    println!("cargo:rerun-if-changed=ui");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") { return; }
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let v = env::var("CARGO_PKG_VERSION").unwrap();
    let root = env::var("CARGO_MANIFEST_DIR").unwrap();
    let rc = format!(
        "1 ICON \"{root}/res/glow.ico\"\n1 24 \"{root}/res/app.manifest\"\n1 VERSIONINFO\nFILEVERSION {n},0\nPRODUCTVERSION {n},0\nBEGIN\n BLOCK \"StringFileInfo\"\n BEGIN\n  BLOCK \"040C04B0\"\n  BEGIN\n   VALUE \"FileDescription\", \"Glow Bots\"\n   VALUE \"ProductName\", \"Glow Bots\"\n   VALUE \"FileVersion\", \"{v}\"\n   VALUE \"ProductVersion\", \"{v}\"\n  END\n END\n BLOCK \"VarFileInfo\"\n BEGIN\n  VALUE \"Translation\", 0x40C, 1200\n END\nEND\n",
        n = v.replace('.', ",")
    );
    fs::write(out.join("app.rc"), rc).unwrap();
    let ok = Command::new("x86_64-w64-mingw32-windres").arg(out.join("app.rc")).arg("-O").arg("coff").arg("-o").arg(out.join("app.res.o")).status().expect("windres").success();
    assert!(ok, "windres a échoué");
    println!("cargo:rustc-link-arg-bins={}", out.join("app.res.o").display());
}
