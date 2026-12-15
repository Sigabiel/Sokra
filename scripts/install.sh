#!/usr/bin/env bash
# Installs or updates Sokra for the current user, on Linux and macOS (on Windows: inside WSL).
#
#   curl -fsSL https://raw.githubusercontent.com/Sigabiel/Sokra/main/scripts/install.sh | bash
#
# Afterwards `sokra` (in a new terminal) starts Sokra on http://localhost:8787.
# Nothing outside these folders is touched; no root rights needed:
#   ~/.local/share/sokra   Sokra itself and its own Node.js (SOKRA_HOME)
#   ~/.local/bin/sokra     the command (SOKRA_BIN_DIR)
#   ~/.sokra               your learning data, created on first start, kept on update and uninstall
#
# Options (environment variables):
#   SOKRA_REF=main         install a branch or tag instead of the latest release
#   SOKRA_FORCE=1          reinstall even if this version is already installed
#   SOKRA_TARBALL=<file>   install from a local source tarball (`git archive --prefix=sokra/ -o sokra.tar.gz HEAD`)
set -euo pipefail

REPO="Sigabiel/Sokra"
NODE_MAJOR=22
SOKRA_HOME="${SOKRA_HOME:-$HOME/.local/share/sokra}"
SOKRA_BIN_DIR="${SOKRA_BIN_DIR:-$HOME/.local/bin}"

say() { printf '\033[1msokra:\033[0m %s\n' "$*"; }
fail() {
  printf '\033[1;31msokra:\033[0m %s\n' "$*" >&2
  exit 1
}
need() { command -v "$1" > /dev/null 2>&1 || fail "$1 is required but not installed."; }

need curl
need tar
need uname

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) fail "Unsupported system $(uname -s). Sokra installs on Linux and macOS (on Windows use WSL, or Docker)." ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) fail "Unsupported processor $(uname -m)." ;;
esac

sha256() {
  if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# --- Which version -----------------------------------------------------------------------------

ref="${SOKRA_REF:-}"
if [ -n "${SOKRA_TARBALL:-}" ]; then
  ref="local"
elif [ -z "$ref" ]; then
  # The latest release; before the first release exists, main.
  ref=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" 2> /dev/null |
    sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n1) || true
  ref="${ref:-main}"
fi

installed=""
if [ -f "$SOKRA_HOME/current/.sokra-ref" ]; then installed=$(cat "$SOKRA_HOME/current/.sokra-ref"); fi
if [ "$ref" = "$installed" ] && [ "$ref" != "main" ] && [ "$ref" != "local" ] && [ -z "${SOKRA_FORCE:-}" ]; then
  say "Sokra $ref is already installed and up to date."
  exit 0
fi

mkdir -p "$SOKRA_HOME" "$SOKRA_BIN_DIR"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# --- Node.js (Sokra's own copy, the system's Node is left alone) --------------------------------

node_dir="$SOKRA_HOME/node"
current_node=""
if [ -x "$node_dir/bin/node" ]; then current_node=$("$node_dir/bin/node" --version); fi
latest_node=$(curl -fsSL "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/SHASUMS256.txt" | grep " node-v.*-$os-$arch.tar.gz$") ||
  fail "Could not look up Node.js $NODE_MAJOR for $os-$arch."
node_file=$(echo "$latest_node" | awk '{print $2}')
node_version=${node_file#node-}
node_version=${node_version%%-*}
if [ "$current_node" != "$node_version" ]; then
  say "Downloading Node.js $node_version"
  curl -fsSL "https://nodejs.org/dist/$node_version/$node_file" -o "$tmp/$node_file"
  [ "$(sha256 "$tmp/$node_file")" = "$(echo "$latest_node" | awk '{print $1}')" ] || fail "Node.js download is corrupt (checksum mismatch)."
  rm -rf "$node_dir.new"
  mkdir -p "$node_dir.new"
  tar -xzf "$tmp/$node_file" -C "$node_dir.new" --strip-components=1
  rm -rf "$node_dir"
  mv "$node_dir.new" "$node_dir"
fi
export PATH="$node_dir/bin:$PATH"

# --- Sokra --------------------------------------------------------------------------------------

if [ -n "${SOKRA_TARBALL:-}" ]; then
  cp "$SOKRA_TARBALL" "$tmp/sokra.tar.gz"
else
  say "Downloading Sokra ($ref)"
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$ref" -o "$tmp/sokra.tar.gz" || fail "Could not download Sokra $ref."
fi
release_dir="$SOKRA_HOME/releases/$(echo "$ref" | tr '/' '-')-$(date +%Y%m%d%H%M%S)"
mkdir -p "$release_dir"
tar -xzf "$tmp/sokra.tar.gz" -C "$release_dir" --strip-components=1

pnpm_version=$(node -p 'require(process.argv[1]).packageManager.split("@")[1]' "$release_dir/package.json")
if [ "$(pnpm --version 2> /dev/null || true)" != "$pnpm_version" ]; then
  say "Installing pnpm $pnpm_version"
  npm install --global --prefix "$node_dir" --silent "pnpm@$pnpm_version" > /dev/null
fi

say "Installing dependencies and building (takes a minute)"
(
  cd "$release_dir"
  export CI=true CHECKPOINT_DISABLE=1
  pnpm install --frozen-lockfile && pnpm --filter @sokra/web build
) > "$tmp/build.log" 2>&1 || {
  tail -n 30 "$tmp/build.log" >&2
  rm -rf "$release_dir"
  fail "Build failed; the previous installation is unchanged."
}
echo "$ref" > "$release_dir/.sokra-ref"

# Switch over only now, so a failed update leaves the working version in place. Keep the previous
# release for a manual rollback and remove older ones.
previous=$(readlink "$SOKRA_HOME/current" 2> /dev/null || true)
ln -sfn "$release_dir" "$SOKRA_HOME/current.new"
mv -f "$SOKRA_HOME/current.new" "$SOKRA_HOME/current" 2> /dev/null || {
  rm -f "$SOKRA_HOME/current"
  mv "$SOKRA_HOME/current.new" "$SOKRA_HOME/current"
}
for dir in "$SOKRA_HOME"/releases/*; do
  [ "$dir" = "$release_dir" ] || [ "$dir" = "$previous" ] || rm -rf "$dir"
done

ln -sfn "$SOKRA_HOME/current/scripts/sokra" "$SOKRA_BIN_DIR/sokra"
version=$(node -p 'require(process.argv[1]).version' "$release_dir/package.json")
say "Sokra $version installed."

# --- PATH ---------------------------------------------------------------------------------------

case ":$PATH:" in
  *":$SOKRA_BIN_DIR:"*) say "Start it with: sokra" ;;
  *)
    case "${SHELL:-}" in
      */zsh) rc="$HOME/.zshrc" ;;
      */bash) if [ "$os" = darwin ]; then rc="$HOME/.bash_profile"; else rc="$HOME/.bashrc"; fi ;;
      *) rc="$HOME/.profile" ;;
    esac
    line="export PATH=\"$SOKRA_BIN_DIR:\$PATH\""
    if ! grep -qsF "$line" "$rc"; then
      printf '\n# Added by the Sokra installer\n%s\n' "$line" >> "$rc"
      say "Added $SOKRA_BIN_DIR to PATH in $rc."
    fi
    say "Open a new terminal and start it with: sokra"
    ;;
esac
