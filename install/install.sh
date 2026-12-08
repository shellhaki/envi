#!/bin/sh
set -eu

REPO="shellhaki/envi"
BINARY="envi"

fail() {
  echo "envi: $1" >&2
  exit 1
}

need() {
  command -v "$1" >/dev/null 2>&1 || fail "'$1' is required but not found on PATH"
}

need curl
need tar

# A self-hosted instance prints its own install line, which sets ENVI_API_URL so this envi talks to that
# server. Without it the CLI is pointed back at Envi Cloud. It is unset here so the envi run below saves the
# URL instead of reading it from this shell.
api="${ENVI_API_URL:-}"
unset ENVI_API_URL

# This one URL installs either the CLI (the default) or a self-hosted Envi instance. Choose the instance with
# `sh -s instance`, ENVI_INSTALL=instance, or by answering 2 below. CI, version numbers and no terminal mean the CLI.
what="${ENVI_INSTALL:-}"
case "${1:-}" in
  instance) what=instance; shift ;;
  cli) what=cli; shift ;;
esac
[ -n "$api" ] && what="${what:-cli}"
if [ -z "$what" ] && [ -z "${1:-}" ] && [ -z "${CI:-}" ] && [ -t 2 ] && [ -r /dev/tty ]; then
  printf '\nWhat would you like to install?\n  1) The envi CLI, on this machine\n  2) An Envi instance: your own server that your team signs in to\nChoose [1]: ' >&2
  read -r answer </dev/tty || answer=1
  [ "$answer" = 2 ] && what=instance
fi
if [ "$what" = instance ]; then
  base="${ENVI_INSTALL_URL:-https://install.envisecrets.com}"
  # The instance installer runs as root, so it only ever comes over HTTPS.
  case "$base" in https://*) ;; *) fail "ENVI_INSTALL_URL must be an https:// URL" ;; esac
  [ "$base" = "https://install.envisecrets.com" ] || printf 'envi: using the instance installer from %s\n' "$base" >&2
  script=$(mktemp)
  curl -fsSL --proto '=https' --tlsv1.2 "$base/instance.sh" -o "$script" || fail "couldn't download the instance installer"
  if [ -r /dev/tty ]; then exec bash "$script" </dev/tty; else exec bash "$script"; fi
fi

os_raw=$(uname -s)
arch_raw=$(uname -m)

case "$os_raw" in
  Darwin) os="darwin" ;;
  Linux) os="linux" ;;
  *) fail "unsupported OS: $os_raw (envi ships darwin and linux/Termux builds only)" ;;
esac

case "$arch_raw" in
  x86_64 | amd64) arch="amd64" ;;
  arm64 | aarch64) arch="arm64" ;;
  armv7l | armv7 | armv6l) arch="armv7" ;;
  *) fail "unsupported architecture: $arch_raw" ;;
esac

if [ "$os" = "darwin" ] && [ "$arch" = "armv7" ]; then
  fail "no darwin/armv7 build exists"
fi

# Termux runs on Android's Linux kernel, so the plain linux build works as-is —
# this only changes where the binary lands, to Termux's own bin directory
# (already on PATH there) instead of ~/.local/bin.
install_dir="${ENVI_INSTALL_DIR:-}"
if [ -z "$install_dir" ]; then
  if [ -n "${PREFIX:-}" ] && [ -d "$PREFIX/bin" ] && echo "$PREFIX" | grep -q com.termux; then
    install_dir="$PREFIX/bin"
  else
    install_dir="$HOME/.local/bin"
  fi
fi

version="${1:-}"
if [ -z "$version" ]; then
  echo "envi: looking up the latest release..."
  tag=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
    | grep '"tag_name"' | head -1 | sed -E 's/.*"tag_name": *"([^"]+)".*/\1/')
  [ -n "$tag" ] || fail "couldn't determine the latest release; pass a version explicitly, e.g. install.sh v0.1.0"
else
  case "$version" in
    v*) tag="$version" ;;
    *) tag="v$version" ;;
  esac
fi
ver="${tag#v}"

archive="${BINARY}_${ver}_${os}_${arch}.tar.gz"
base_url="https://github.com/$REPO/releases/download/$tag"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

echo "envi: downloading $archive ($tag)..."
# The archive is ~10MB, which is long enough that silence reads as a hang.
# Only when someone is actually watching, though: piped into a log or a CI
# step, a progress bar is thousands of useless carriage returns.
if [ -t 2 ]; then progress="-#"; else progress="-s"; fi
curl -fL "$progress" -S "$base_url/$archive" -o "$work/$archive" \
  || fail "download failed — check that $tag exists and has a $os/$arch build"
curl -fsSL "$base_url/checksums.txt" -o "$work/checksums.txt" \
  || fail "couldn't download checksums.txt for $tag"

echo "envi: verifying checksum..."
expected=$(grep " $archive\$" "$work/checksums.txt" | awk '{print $1}')
[ -n "$expected" ] || fail "no checksum entry found for $archive"
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$work/$archive" | awk '{print $1}')
elif command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 "$work/$archive" | awk '{print $1}')
else
  fail "neither sha256sum nor shasum is available to verify the download"
fi
[ "$expected" = "$actual" ] || fail "checksum mismatch for $archive — expected $expected, got $actual"

mkdir -p "$install_dir"
tar -xzf "$work/$archive" -C "$work" "$BINARY"
mv "$work/$BINARY" "$install_dir/$BINARY"
chmod +x "$install_dir/$BINARY"

echo "envi: installed $tag to $install_dir/$BINARY"

if command -v "$install_dir/$BINARY" >/dev/null 2>&1; then
  "$install_dir/$BINARY" version
  if [ -n "$api" ]; then
    # Saved even when the server doesn't answer from here yet (a VPN, say); the warning says so.
    "$install_dir/$BINARY" set-url "$api" >/dev/null 2>&1 \
      || { echo "envi: warning: no Envi API answered at $api yet; saved it anyway." >&2
           "$install_dir/$BINARY" set-url "$api" --force >/dev/null || fail "$api is not an API URL like https://api.example.com"; }
    echo "envi: this envi uses $api. Run envi to sign in."
  else
    "$install_dir/$BINARY" set-url --reset >/dev/null 2>&1 || true
    echo "envi: this envi uses Envi Cloud. Run envi to sign in."
  fi
fi

# An older envi earlier on PATH (an npm/bun install, say) keeps running
# instead of this copy, and nothing above shows the install did not take.
resolved=$(command -v "$BINARY" 2>/dev/null || true)
if [ -n "$resolved" ] && [ "$resolved" != "$install_dir/$BINARY" ]; then
  echo "envi: warning: 'envi' on your PATH is $resolved, not the copy just installed." >&2
  echo "envi: that older copy will keep running instead. Remove it, or put $install_dir first on your PATH:" >&2
  echo "  export PATH=\"$install_dir:\$PATH\"" >&2
else
  case ":$PATH:" in
    *":$install_dir:"*) ;;
    *) echo "envi: $install_dir is not on your PATH — add this to your shell profile:"
       echo "  export PATH=\"$install_dir:\$PATH\"" ;;
  esac
fi
