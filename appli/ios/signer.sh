#!/bin/sh
# Signe l'IPA construit par construire.sh avec le certificat fourni par les secrets GitHub Actions.
# Variables : IOS_P12 (base64 du .p12 avec sa clé privée), IOS_P12_PASSWORD (mot de passe du .p12),
#             IOS_PROFILE (base64 du .mobileprovision), IOS_TEAM_ID (facultatif : vérifie l'équipe).
# Écrit "$out/signature.txt" (entreprise ou ad-hoc) et "$out/bundle-id.txt" (identifiant signé).
# Seule une signature entreprise (In-House) ou Ad Hoc permet l'installation par lien iOS.
set -e
cd "$(dirname "$0")"
out=$(mkdir -p "${1:-sortie}" && cd "${1:-sortie}" && pwd)
app="$out/Payload/GlowBots.app"
[ -d "$app" ] || { echo "signer.sh : $app introuvable (construis d'abord l'IPA)."; exit 1; }
: "${IOS_P12:?IOS_P12 manquant}"
: "${IOS_PROFILE:?IOS_PROFILE manquant}"
work=$(mktemp -d)
kc="$work/cle.keychain-db"
cleanup() {
  security delete-keychain "$kc" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

b64() { printf '%s' "$1" | tr -d ' \n\r\t' | openssl base64 -d -A > "$2"; }
b64 "$IOS_P12" "$work/cert.p12"
b64 "$IOS_PROFILE" "$work/profil.mobileprovision"
[ -s "$work/cert.p12" ] || { echo "signer.sh : le certificat .p12 est vide ou pas en base64."; exit 1; }
[ -s "$work/profil.mobileprovision" ] || { echo "signer.sh : le profil .mobileprovision est vide ou pas en base64."; exit 1; }

# Profil : nom, équipe, identifiant d'appli, expiration, type.
security cms -D -i "$work/profil.mobileprovision" > "$work/profil.plist" 2>/dev/null || { echo "signer.sh : le profil .mobileprovision est illisible."; exit 1; }
pbuddy() { /usr/libexec/PlistBuddy -c "Print :$1" "$work/profil.plist" 2>/dev/null; }
appid=$(pbuddy "Entitlements:application-identifier")
team=$(pbuddy "TeamIdentifier:0")
nom=$(pbuddy "Name")
echo "Profil : ${nom:-sans nom} (équipe ${team:-?}, expire $(pbuddy "ExpirationDate" || true))"
if [ -z "$team" ] || [ -z "$appid" ]; then echo "signer.sh : profil sans équipe ou sans identifiant d'appli."; exit 1; fi
if [ -n "$IOS_TEAM_ID" ] && [ "$IOS_TEAM_ID" != "$team" ]; then
  echo "signer.sh : le profil est de l'équipe $team, pas de $IOS_TEAM_ID."; exit 1
fi
if [ -n "$(pbuddy "ExpirationDate" || true)" ]; then
  python3 - "$work/profil.plist" <<'PY' || { echo "signer.sh : le profil est expiré, refais-en un."; exit 1; }
import plistlib, sys, datetime
d = plistlib.load(open(sys.argv[1], 'rb'))
e = d.get('ExpirationDate')
if e is None:
    sys.exit(0)
if e.tzinfo is None:
    e = e.replace(tzinfo=datetime.timezone.utc)
sys.exit(0 if e > datetime.datetime.now(datetime.timezone.utc) else 1)
PY
fi

all=$(pbuddy "ProvisionsAllDevices")
dev=$(pbuddy "ProvisionedDevices:0")
gett=$(pbuddy "Entitlements:get-task-allow")
if [ "$all" = "true" ]; then
  genre="entreprise"
elif [ -n "$dev" ]; then
  if [ "$gett" = "true" ]; then
    echo "signer.sh : c'est un profil de développement (lié à un Mac, 7 jours) : Apple n'autorise pas l'installation par lien. Il faut un certificat d'entreprise ou un profil Ad Hoc."
    exit 1
  fi
  genre="ad-hoc"
else
  echo "signer.sh : ce profil n'autorise pas l'installation par lien (profil App Store ?). Il faut un certificat d'entreprise ou un profil Ad Hoc."
  exit 1
fi
echo "Type de signature : $genre"

# Identifiant de l'appli : celui du profil s'il impose un identifiant précis.
bid=$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$app/Info.plist")
suffix=${appid#*.}
case "$suffix" in
  "*") : ;;
  *"*")
    prefix=${suffix%'*'}
    case "$bid" in
      "$prefix"*) : ;;
      *) bid="${prefix}glowbots"; /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $bid" "$app/Info.plist" ;;
    esac
    ;;
  *)
    if [ "$bid" != "$suffix" ]; then
      bid="$suffix"
      /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $bid" "$app/Info.plist"
    fi
    ;;
esac
echo "Identifiant de l'appli : $bid"

# Droits : ceux du profil, avec l'identifiant réel et sans droit de débogage.
plutil -extract Entitlements xml1 -o "$work/droits.plist" "$work/profil.plist"
/usr/libexec/PlistBuddy -c "Set :application-identifier $team.$bid" "$work/droits.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :application-identifier string $team.$bid" "$work/droits.plist"
/usr/libexec/PlistBuddy -c "Set :get-task-allow false" "$work/droits.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :get-task-allow bool false" "$work/droits.plist"
if /usr/libexec/PlistBuddy -c "Print :keychain-access-groups" "$work/droits.plist" >/dev/null 2>&1; then
  n=$(/usr/libexec/PlistBuddy -c "Print :keychain-access-groups" "$work/droits.plist" | grep -c . || true)
  i=0
  while [ "$i" -lt "$n" ]; do
    v=$(/usr/libexec/PlistBuddy -c "Print :keychain-access-groups:$i" "$work/droits.plist")
    case "$v" in
      *"*") /usr/libexec/PlistBuddy -c "Set :keychain-access-groups:$i $team.$bid" "$work/droits.plist" ;;
      "$team.$suffix") [ "$bid" = "$suffix" ] || /usr/libexec/PlistBuddy -c "Set :keychain-access-groups:$i $team.$bid" "$work/droits.plist" ;;
    esac
    i=$((i + 1))
  done
fi

# Trousseau temporaire avec le certificat.
kcpass=$(openssl rand -hex 16)
security create-keychain -p "$kcpass" "$kc"
security set-keychain-settings -lut 21600 "$kc"
security unlock-keychain -p "$kcpass" "$kc"
if ! security import "$work/cert.p12" -k "$kc" -P "${IOS_P12_PASSWORD:-}" -A -t cert -f pkcs12 >/dev/null; then
  echo "signer.sh : certificat .p12 illisible (mot de passe faux ?)."; exit 1
fi
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$kcpass" "$kc" >/dev/null
security list-keychains -d user -s "$kc" $(security list-keychains -d user | tr -d '"')
ident=$(security find-identity -v -p codesigning "$kc" | awk '/^ *[0-9]+\) / {print $2; exit}')
if [ -z "$ident" ]; then
  echo "signer.sh : aucune identité de signature valide dans le .p12 (clé privée manquante ou certificat expiré)."; exit 1
fi
echo "Certificat utilisé : $(security find-identity -v -p codesigning "$kc" | awk '/^ *[0-9]+\) / {sub(/^ *[0-9]+\) [0-9A-F]+ /, ""); print; exit}')"

# Signature de l'appli, avec le profil incorporé.
rm -f "$app/embedded.mobileprovision"
cp "$work/profil.mobileprovision" "$app/embedded.mobileprovision"
codesign --force --sign "$ident" --entitlements "$work/droits.plist" --timestamp=none "$app"
codesign --verify --deep --strict --verbose=2 "$app"

(cd "$out" && rm -f GlowBots.ipa && zip -qry GlowBots.ipa Payload)
echo "$genre" > "$out/signature.txt"
echo "$bid" > "$out/bundle-id.txt"
ls -l "$out/GlowBots.ipa"
