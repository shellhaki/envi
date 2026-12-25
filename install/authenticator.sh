#!/bin/sh
# Installs Envi Authenticator on Mac and Linux: curl -fsSL https://install.envisecrets.com/authenticator.sh | sh
# Run it again to update.
set -eu

URL="https://install.envisecrets.com/authenticator"

fail() {
  echo "envi: $1" >&2
  exit 1
}

WEB="The web app works here: https://authenticator.envisecrets.com"

command -v curl >/dev/null 2>&1 || fail "'curl' is required but not found on PATH"

download() {
  echo "envi: downloading Envi Authenticator..."
  curl -fsSL --proto '=https' --tlsv1.2 "$URL/$1" -o "$2" || fail "couldn't download Envi Authenticator"
}

# The system's own package manager installs it, with what it needs. It asks for your password.
install_linux() {
  [ "$(uname -m)" = x86_64 ] || fail "there is no Linux app for $(uname -m) yet. $WEB"
  as_root=""
  if [ "$(id -u)" != 0 ]; then
    command -v sudo >/dev/null 2>&1 || fail "'sudo' is required to install a package"
    as_root=sudo
  fi
  work=$(mktemp -d)
  # Where the package manager's own user can read it.
  chmod 755 "$work"
  trap 'rm -rf "$work"' EXIT INT TERM
  if command -v apt-get >/dev/null 2>&1; then
    download deb "$work/envi-authenticator.deb"
    $as_root apt-get install -y "$work/envi-authenticator.deb"
  elif command -v dnf >/dev/null 2>&1; then
    download rpm "$work/envi-authenticator.rpm"
    $as_root dnf install -y "$work/envi-authenticator.rpm"
  elif command -v zypper >/dev/null 2>&1; then
    download rpm "$work/envi-authenticator.rpm"
    $as_root zypper --non-interactive install --allow-unsigned-rpm "$work/envi-authenticator.rpm"
  else
    folder="$HOME/.local/bin"
    mkdir -p "$folder"
    download appimage "$work/envi-authenticator"
    chmod +x "$work/envi-authenticator"
    mv "$work/envi-authenticator" "$folder/envi-authenticator"
    echo "envi: installed. Start it with $folder/envi-authenticator"
    return
  fi
  echo "envi: installed. Open Envi Authenticator from your apps."
}

case "$(uname -s)" in
  Darwin) ;;
  Linux) install_linux; exit 0 ;;
  *) fail "there is no app for $(uname -s) yet. $WEB" ;;
esac

# On a Mac, a file fetched with curl isn't marked as downloaded from the internet, so macOS opens the app without
# the "could not verify" prompt a browser download gets.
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

download mac "$work/Authenticator.dmg"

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
