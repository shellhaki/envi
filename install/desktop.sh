#!/bin/sh
# Installs Envi for Mac: curl -fsSL https://install.envisecrets.com/desktop.sh | sh
# A file fetched with curl isn't marked as downloaded from the internet, so macOS opens the app without
# the "could not verify" prompt a browser download gets. The app updates itself after this.
set -eu

URL="https://install.envisecrets.com/desktop"

fail() {
  echo "envi: $1" >&2
  exit 1
}

[ "$(uname -s)" = Darwin ] || fail "the desktop app is only for macOS for now. The CLI works here: curl -fsSL https://install.envisecrets.com | sh"
command -v curl >/dev/null 2>&1 || fail "'curl' is required but not found on PATH"
command -v hdiutil >/dev/null 2>&1 || fail "'hdiutil' is required but not found on PATH"

# /Applications when it can be written to, otherwise the user's own Applications folder.
dest="${ENVI_DESKTOP_DIR:-/Applications}"
if [ -z "${ENVI_DESKTOP_DIR:-}" ] && [ ! -w "$dest" ]; then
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

echo "envi: downloading Envi for Mac..."
curl -fsSL --proto '=https' --tlsv1.2 "$URL" -o "$work/Envi.dmg" || fail "couldn't download Envi.dmg"

mkdir "$mount"
hdiutil attach "$work/Envi.dmg" -nobrowse -readonly -quiet -mountpoint "$mount" || fail "couldn't open Envi.dmg"
[ -d "$mount/Envi.app" ] || fail "Envi.dmg doesn't contain Envi.app"

# A running copy is quit first so the new one replaces it cleanly.
if pgrep -x Envi >/dev/null 2>&1; then
  echo "envi: quitting the running Envi..."
  osascript -e 'quit app "Envi"' >/dev/null 2>&1 || true
  sleep 1
fi

echo "envi: installing to $dest/Envi.app..."
rm -rf "$dest/Envi.app"
ditto "$mount/Envi.app" "$dest/Envi.app" || fail "couldn't copy Envi.app to $dest"

echo "envi: installed. Opening Envi; press Option-Command-E in any app to find a secret."
open "$dest/Envi.app" || true
