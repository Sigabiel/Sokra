#!/usr/bin/env bash
# Installs or updates Sokra for the current user, on Linux and macOS (on Windows: inside WSL).
#
#   curl -fsSL https://raw.githubusercontent.com/Sigabiel/Sokra/main/scripts/install.sh | bash
#
# Afterwards `sokra` (in a new terminal) starts Sokra on http://localhost:8787.
# Nothing outside these folders is touched; no root rights needed:
#   ~/.local/share/sokra   Sokra itself, plus its own Node.js and pnpm if the system has none that fit (SOKRA_HOME)
#   ~/.local/bin/sokra     the command (SOKRA_BIN_DIR)
#   ~/.sokra               your learning data, created on first start, kept on update and uninstall
#
# Node.js 22 or newer and pnpm 10 already on the system are used as they are. Otherwise the script
# downloads its own copies into SOKRA_HOME, which leaves the system's Node.js and pnpm alone.
#
# Options (environment variables):
#   SOKRA_REF=main         install a branch or tag instead of the latest release
#   SOKRA_FORCE=1          reinstall even if this version is already installed
#   SOKRA_OWN_NODE=1       always use Sokra's own Node.js, even if the system has a suitable one
#   SOKRA_TARBALL=<file>   install from a local source tarball (`git archive --prefix=sokra/ -o sokra.tar.gz HEAD`)
set -euo pipefail

REPO="Sigabiel/Sokra"
NODE_MAJOR=22
SOKRA_HOME="${SOKRA_HOME:-$HOME/.local/share/sokra}"
SOKRA_BIN_DIR="${SOKRA_BIN_DIR:-$HOME/.local/bin}"

# --- Output: steps with spinner and progress bar in a terminal, plain lines otherwise -----------

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != dumb ]; then
  tty=1
  bold=$'\033[1m' dim=$'\033[2m' green=$'\033[32m' red=$'\033[31m' teal=$'\033[36m' reset=$'\033[0m'
else
  tty=""
  bold="" dim="" green="" red="" teal="" reset=""
fi
FRAMES=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏)
step_no=0
STEPS=6

cleanup() {
  jobs -p | xargs kill 2> /dev/null || true
  [ -z "$tty" ] || printf '\033[?25h' # show the cursor again
  rm -rf "${tmp:-}"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

say() { printf '%s\n' "$*"; }
fail() {
  printf '\n%s✗ %s%s\n' "$red$bold" "$*" "$reset" >&2
  exit 1
}
need() { command -v "$1" > /dev/null 2>&1 || fail "$1 is required but not installed."; }

# "[2/6]" prefix of the current step.
counter() { printf '%s[%d/%d]%s' "$dim" "$step_no" "$STEPS" "$reset"; }
next_step() { step_no=$((step_no + 1)); }

# A step that needs no waiting: one line with a check mark.
done_step() {
  next_step
  printf '%s %s✓%s %s\n' "$(counter)" "$green" "$reset" "$*"
}

# Runs a command as a step: spinner and elapsed time while it runs, ✓ or ✗ when done. The command's
# output goes to a log, shown (its end) only if it fails.
#   run_step "Installing dependencies" pnpm install
run_step() {
  local label="$1" log="$tmp/step-$step_no.log" start=$SECONDS pid rc i=0
  shift
  next_step
  if [ -n "$tty" ]; then
    printf '\033[?25l'
    "$@" > "$log" 2>&1 &
    pid=$!
    while kill -0 "$pid" 2> /dev/null; do
      printf '\r\033[K%s %s%s%s %s %s%ss%s' "$(counter)" "$teal" "${FRAMES[i++ % ${#FRAMES[@]}]}" "$reset" "$label" "$dim" "$((SECONDS - start))" "$reset"
      sleep 0.1
    done
    if wait "$pid"; then rc=0; else rc=$?; fi
    printf '\r\033[K\033[?25h'
  else
    printf '%s %s …\n' "$(counter)" "$label"
    if "$@" > "$log" 2>&1; then rc=0; else rc=$?; fi
  fi
  if [ "$rc" -eq 0 ]; then
    printf '%s %s✓%s %s %s(%ss)%s\n' "$(counter)" "$green" "$reset" "$label" "$dim" "$((SECONDS - start))" "$reset"
  else
    printf '%s %s✗%s %s\n' "$(counter)" "$red" "$reset" "$label"
    printf '%s' "$dim" >&2
    tail -n 25 "$log" | sed 's/^/    /' >&2
    printf '%s' "$reset" >&2
  fi
  return "$rc"
}

mb() { awk -v b="$1" 'BEGIN { printf "%.1f MB", b / 1048576 }'; }

# Downloads a file as a step, with a progress bar when the size is known.
#   download "Downloading Node.js v22.1.0" <url> <file>
download() {
  local label="$1" url="$2" out="$3" start=$SECONDS total pid rc size pct fill bar width i=0
  next_step
  if [ -z "$tty" ]; then
    printf '%s %s …\n' "$(counter)" "$label"
    curl -fsSL "$url" -o "$out" || return 1
    printf '%s %s✓%s %s\n' "$(counter)" "$green" "$reset" "$label"
    return 0
  fi
  # The line must fit the terminal, or the redraw breaks: the bar shrinks on narrow terminals.
  width=$(($(tput cols 2> /dev/null || echo 80) - ${#label} - 36))
  [ "$width" -le 24 ] || width=24
  total=$(curl -fsSIL "$url" 2> /dev/null | tr -d '\r' | awk 'tolower($1) == "content-length:" { n = $2 } END { print n + 0 }') || total=0
  [ "$width" -ge 5 ] || total=0 # too narrow for a bar: spinner and size only
  printf '\033[?25l'
  curl -fsSL "$url" -o "$out" &
  pid=$!
  while kill -0 "$pid" 2> /dev/null; do
    size=0
    [ ! -f "$out" ] || size=$(wc -c < "$out" | tr -d ' ')
    if [ "$total" -gt 0 ]; then
      pct=$((size * 100 / total))
      fill=$((pct * width / 100))
      bar="$teal$(printf '%*s' "$fill" '' | tr ' ' '#' | sed 's/#/━/g')$reset$dim$(printf '%*s' $((width - fill)) '' | tr ' ' '#' | sed 's/#/─/g')$reset"
      printf '\r\033[K%s   %s %s %3d%% %s%s / %s%s' "$(counter)" "$label" "$bar" "$pct" "$dim" "$(mb "$size")" "$(mb "$total")" "$reset"
    else
      printf '\r\033[K%s %s%s%s %s %s%s%s' "$(counter)" "$teal" "${FRAMES[i++ % ${#FRAMES[@]}]}" "$reset" "$label" "$dim" "$(mb "$size")" "$reset"
    fi
    sleep 0.1
  done
  if wait "$pid"; then rc=0; else rc=$?; fi
  printf '\r\033[K\033[?25h'
  if [ "$rc" -eq 0 ]; then
    size=$(wc -c < "$out" | tr -d ' ')
    printf '%s %s✓%s %s %s(%s, %ss)%s\n' "$(counter)" "$green" "$reset" "$label" "$dim" "$(mb "$size")" "$((SECONDS - start))" "$reset"
  else
    printf '%s %s✗%s %s\n' "$(counter)" "$red" "$reset" "$label"
  fi
  return "$rc"
}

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
  say "${green}✓${reset} Sokra $ref is already installed and up to date."
  exit 0
fi

printf '\n%sSokra%s %sinstalling %s into %s%s\n\n' "$bold" "$reset" "$dim" "$ref" "${SOKRA_HOME/#$HOME/\~}" "$reset"

mkdir -p "$SOKRA_HOME" "$SOKRA_BIN_DIR"
tmp=$(mktemp -d)
base_path="$PATH"

# --- Node.js: the system's if it fits, Sokra's own copy otherwise ------------------------------

own_node="$SOKRA_HOME/node"
node_source=""

# The system's node (outside SOKRA_HOME), if it is an even (LTS) major version of 22 or newer.
system_node() {
  local bin major
  bin=$(PATH="$base_path" command -v node 2> /dev/null) || return 1
  case "$bin" in "$SOKRA_HOME"/*) return 1 ;; esac
  major=$("$bin" -p 'process.versions.node.split(".")[0]' 2> /dev/null) || return 1
  [ "$major" -ge "$NODE_MAJOR" ] && [ $((major % 2)) -eq 0 ] || return 1
  dirname "$bin"
}

use_own_node() {
  local current="" latest file version
  if [ -x "$own_node/bin/node" ]; then current=$("$own_node/bin/node" --version); fi
  latest=$(curl -fsSL "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/SHASUMS256.txt" | grep " node-v.*-$os-$arch.tar.gz$") ||
    fail "Could not look up Node.js $NODE_MAJOR for $os-$arch."
  file=$(echo "$latest" | awk '{print $2}')
  version=${file#node-}
  version=${version%%-*}
  if [ "$current" = "$version" ]; then
    done_step "Node.js $version ${dim}(Sokra's own)${reset}"
  else
    download "Downloading Node.js $version" "https://nodejs.org/dist/$version/$file" "$tmp/$file" ||
      fail "Could not download Node.js."
    [ "$(sha256 "$tmp/$file")" = "$(echo "$latest" | awk '{print $1}')" ] || fail "Node.js download is corrupt (checksum mismatch)."
    rm -rf "$own_node.new"
    mkdir -p "$own_node.new"
    tar -xzf "$tmp/$file" -C "$own_node.new" --strip-components=1
    rm -rf "$own_node"
    mv "$own_node.new" "$own_node"
  fi
  node_dir="$own_node/bin"
  node_source=own
  export PATH="$node_dir:$base_path"
}

if [ -z "${SOKRA_OWN_NODE:-}" ] && node_dir=$(system_node); then
  node_source=system
  export PATH="$node_dir:$base_path"
  done_step "Node.js $(node --version) ${dim}(found on this system)${reset}"
else
  use_own_node
fi

# --- Sokra source ------------------------------------------------------------------------------

if [ -n "${SOKRA_TARBALL:-}" ]; then
  cp "$SOKRA_TARBALL" "$tmp/sokra.tar.gz"
  done_step "Sokra source ${dim}($SOKRA_TARBALL)${reset}"
else
  download "Downloading Sokra $ref" "https://codeload.github.com/$REPO/tar.gz/$ref" "$tmp/sokra.tar.gz" ||
    fail "Could not download Sokra $ref."
fi
release_dir="$SOKRA_HOME/releases/$(echo "$ref" | tr '/' '-')-$(date +%Y%m%d%H%M%S)"
mkdir -p "$release_dir"
tar -xzf "$tmp/sokra.tar.gz" -C "$release_dir" --strip-components=1
abandon() {
  rm -rf "$release_dir"
  fail "$1 The previous installation is unchanged."
}

# --- pnpm: the system's if the major version matches, Sokra's own copy otherwise ----------------

pnpm_version=$(node -p 'require(process.argv[1]).packageManager.split("@")[1]' "$release_dir/package.json")
own_pnpm="$SOKRA_HOME/pnpm"
pnpm_dir=""
setup_pnpm() {
  local bin
  if bin=$(PATH="$base_path" command -v pnpm 2> /dev/null) && [ "${bin#"$SOKRA_HOME"/}" = "$bin" ] &&
    [ "$("$bin" --version 2> /dev/null | cut -d. -f1)" = "${pnpm_version%%.*}" ]; then
    pnpm_dir=$(dirname "$bin")
    done_step "pnpm $("$bin" --version) ${dim}(found on this system)${reset}"
  elif [ -x "$own_pnpm/bin/pnpm" ] && [ "$("$own_pnpm/bin/pnpm" --version 2> /dev/null)" = "$pnpm_version" ]; then
    pnpm_dir="$own_pnpm/bin"
    done_step "pnpm $pnpm_version ${dim}(Sokra's own)${reset}"
  else
    run_step "Installing pnpm $pnpm_version" npm install --global --prefix "$own_pnpm" --no-fund --no-audit "pnpm@$pnpm_version" ||
      abandon "Could not install pnpm."
    pnpm_dir="$own_pnpm/bin"
  fi
  export PATH="$pnpm_dir:$node_dir:$base_path"
}
setup_pnpm

# --- Dependencies and build ---------------------------------------------------------------------

install_deps() { (cd "$release_dir" && CI=true CHECKPOINT_DISABLE=1 pnpm install --frozen-lockfile); }
build_web() { (cd "$release_dir" && pnpm --filter @sokra/web build); }

if ! run_step "Installing dependencies" install_deps; then
  # Native modules (SQLite) may have no prebuilt binary for an unusual system Node: retry with ours.
  [ "$node_source" = system ] || abandon "Installing dependencies failed."
  printf '    %sRetrying with Sokra'"'"'s own Node.js%s\n' "$dim" "$reset"
  STEPS=$((STEPS + 2))
  use_own_node
  export PATH="$pnpm_dir:$node_dir:$base_path"
  rm -rf "$release_dir/node_modules"
  run_step "Installing dependencies" install_deps || abandon "Installing dependencies failed."
fi
run_step "Building the app" build_web || abandon "Building the app failed."

# What `sokra` needs at start: which Node.js and pnpm, and the Node ABI the native modules were built for.
echo "$ref" > "$release_dir/.sokra-ref"
node -p 'process.versions.modules' > "$release_dir/.sokra-abi"
printf 'NODE_DIR=%q\nPNPM_DIR=%q\n' "$node_dir" "$pnpm_dir" > "$SOKRA_HOME/env"

# Switch over only now, so a failed update leaves the working version in place. Keep the previous
# release for a manual rollback and remove older ones.
previous=$(readlink "$SOKRA_HOME/current" 2> /dev/null || true)
# Not `mv` onto the link: it follows a link to a directory and moves the new link into the old release.
ln -sfn "$release_dir" "$SOKRA_HOME/current"
[ "$(readlink "$SOKRA_HOME/current")" = "$release_dir" ] || abandon "Could not switch $SOKRA_HOME/current to the new version."
for dir in "$SOKRA_HOME"/releases/*; do
  [ "$dir" = "$release_dir" ] || [ "$dir" = "$previous" ] || rm -rf "$dir"
done
[ "$node_source" = own ] || rm -rf "$own_node"

ln -sfn "$SOKRA_HOME/current/scripts/sokra" "$SOKRA_BIN_DIR/sokra"

# --- PATH ---------------------------------------------------------------------------------------

new_terminal=""
case ":$base_path:" in
  *":$SOKRA_BIN_DIR:"*) ;;
  *)
    case "${SHELL:-}" in
      */zsh) rc="$HOME/.zshrc" ;;
      */bash) if [ "$os" = darwin ]; then rc="$HOME/.bash_profile"; else rc="$HOME/.bashrc"; fi ;;
      *) rc="$HOME/.profile" ;;
    esac
    line="export PATH=\"$SOKRA_BIN_DIR:\$PATH\""
    grep -qsF "$line" "$rc" || printf '\n# Added by the Sokra installer\n%s\n' "$line" >> "$rc"
    new_terminal=1
    ;;
esac
done_step "Command ${bold}sokra${reset} linked into ${SOKRA_BIN_DIR/#$HOME/\~}"

version=$(node -p 'require(process.argv[1]).version' "$release_dir/package.json")
printf '\n%s✓ Sokra %s is installed.%s\n\n' "$green$bold" "$version" "$reset"
if [ -n "$new_terminal" ]; then
  printf '  Open a new terminal, then start it with %ssokra%s\n' "$bold" "$reset"
else
  printf '  Start it with %ssokra%s\n' "$bold" "$reset"
fi
printf '  %sOpens on http://localhost:8787 · sokra --port <port> for another port · sokra help%s\n\n' "$dim" "$reset"
