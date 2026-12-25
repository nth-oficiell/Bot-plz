#!/bin/sh
# Compile l'appli et fabrique l'installateur : sh installateur/construire.sh [dossier de sortie]
set -e
cd "$(dirname "$0")/.."
out=$(mkdir -p "${1:-sortie}" && cd "${1:-sortie}" && pwd)
v=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
cargo build --release --target x86_64-pc-windows-gnu
exe=$(cd "${CARGO_TARGET_DIR:-target}/x86_64-pc-windows-gnu/release" && pwd)/GlowBots.exe
cd installateur
makensis -V2 -DVERSION="$v" "-DEXE=$exe" "-DSORTIE=$out/Installer Glow Bots.exe" installe.nsi
ls -l "$out"
