#!/bin/sh
# Construit l'appli iOS et un IPA non signé : sh construire.sh [dossier de sortie]
# À lancer sur macOS avec Xcode (ou par GitHub Actions, voir .github/workflows/ios.yml).
set -e
cd "$(dirname "$0")"
out=$(mkdir -p "${1:-sortie}" && cd "${1:-sortie}" && pwd)
app="$out/Payload/GlowBots.app"
rm -rf "$out/Payload" "$out/GlowBots.ipa"
mkdir -p "$app"

# Icônes de l'appli, à partir du logo du site (web/icon-512.png).
src="../../web/icon-512.png"
for size in "40:Icon-20@2x" "60:Icon-20@3x" "58:Icon-29@2x" "87:Icon-29@3x" "80:Icon-40@2x" "120:Icon-40@3x" \
            "120:Icon-60@2x" "180:Icon-60@3x" "76:Icon-76" "152:Icon-76@2x" "167:Icon-83.5@2x" "1024:Icon-1024"; do
  px=${size%%:*}
  name=${size#*:}
  sips -z "$px" "$px" "$src" --out "$app/$name.png" >/dev/null
done
cp "$src" "$app/Logo.png"
cp GlowBots/Info.plist "$app/Info.plist"

sdk=$(xcrun --sdk iphoneos --show-sdk-path)
xcrun --sdk iphoneos swiftc \
  -swift-version 5 \
  -target arm64-apple-ios16.0 \
  -sdk "$sdk" \
  -O -whole-module-optimization \
  -module-name GlowBots \
  GlowBots/main.swift \
  GlowBots/AppDelegate.swift \
  GlowBots/Core.swift \
  GlowBots/PanelAddress.swift \
  GlowBots/Manager.swift \
  GlowBots/RootView.swift \
  GlowBots/HomePage.swift \
  GlowBots/BotsPage.swift \
  GlowBots/BotPage.swift \
  GlowBots/SettingsView.swift \
  GlowBots/Images.swift \
  GlowBots/Pages.swift \
  GlowBots/PagesMore.swift \
  GlowBots/PageMessages.swift \
  GlowBots/PageFiles.swift \
  GlowBots/PageManager.swift \
  GlowBots/PageTeam.swift \
  -o "$app/GlowBots"

plutil -lint "$app/Info.plist" >/dev/null
(cd "$out" && zip -qry GlowBots.ipa Payload)
echo "IPA prêt : $out/GlowBots.ipa"
ls -l "$out/GlowBots.ipa"
