#!/bin/sh
# Installs Envi Authenticator for Mac: curl -fsSL https://install.envisecrets.com/authenticator.sh | sh
# A file fetched with curl isn't marked as downloaded from the internet, so macOS opens the app without
# the "could not verify" prompt a browser download gets. Run it again to update.
set -eu

URL="https://install.envisecrets.com/authenticator"

fail() {
  echo "envi: $1" >&2
  exit 1
}

[ "$(uname -s)" = Darwin ] || fail "the desktop app is only for macOS for now. The web app works here: https://authenticator.envisecrets.com"
command -v curl >/dev/null 2>&1 || fail "'curl' is required but not found on PATH"
command -v hdiutil >/dev/null 2>&1 || fail "'hdiutil' is required but not found on PATH"

# /Applications when it can be written to, otherwise the user's own Applications folder.
dest="${ENVI_AUTHENTICATOR_DIR:-/Applications}"
if [ -z "${ENVI_AUTHENTICATOR_DIR:-}" ] && [ ! -w "$dest" ]; then
  dest="$HOME/Applications"
fi
mkdir -p "$dest"

work=$(mktemp -d)
mount="$work/mount"
cleanup() {
  hdiutil detach "$mount" -quiet >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT INT TERM

echo "envi: downloading Envi Authenticator..."
curl -fsSL --proto '=https' --tlsv1.2 "$URL" -o "$work/Authenticator.dmg" || fail "couldn't download Authenticator.dmg"

mkdir "$mount"
hdiutil attach "$work/Authenticator.dmg" -nobrowse -readonly -quiet -mountpoint "$mount" || fail "couldn't open Authenticator.dmg"
[ -d "$mount/Envi Authenticator.app" ] || fail "Authenticator.dmg doesn't contain Envi Authenticator.app"

# A running copy is quit first so the new one replaces it cleanly.
if pgrep -x envi-authenticator >/dev/null 2>&1; then
  echo "envi: quitting the running app..."
  osascript -e 'quit app "Envi Authenticator"' >/dev/null 2>&1 || true
  sleep 1
fi

echo "envi: installing to $dest/Envi Authenticator.app..."
rm -rf "$dest/Envi Authenticator.app"
ditto "$mount/Envi Authenticator.app" "$dest/Envi Authenticator.app" || fail "couldn't copy Envi Authenticator.app to $dest"

echo "envi: installed. Opening Envi Authenticator."
open "$dest/Envi Authenticator.app" || true
