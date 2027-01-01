#!/usr/bin/env bash
# Glyph development launcher — builds and runs the real production app in an
# isolated profile. Documentation: docs/design-transformation/DEV_PROFILE.md
#
#   scripts/glyph-dev.sh build     # frontend + debug binary + "Glyph Dev.app"
#   scripts/glyph-dev.sh launch    # open the app (isolated HOME, dev keychain)
#   scripts/glyph-dev.sh run       # build, then launch
#   scripts/glyph-dev.sh attach    # run in this terminal with logs on stdout
#   scripts/glyph-dev.sh status    # paths, build state and running instances
#
#   GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch
#                                  # sandbox profile for automation and evidence:
#                                  # synthetic home, fixture project, no SSH,
#                                  # Kubernetes, Docker, cloud or AI credentials,
#                                  # profile-local clipboard
#
# Never touches the installed HUSK app, ~/.husk, its app-data/WebKit stores or
# its Keychain items. Release builds ignore GLYPH_DEV_PROFILE.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/.glyph-dev"
REAL_HOME="${GLYPH_DEV_REAL_HOME:-$HOME}"
if [ "${GLYPH_DEV_SANDBOX:-0}" = "1" ]; then
  # Outside the real home so no captured path carries the account name.
  PROFILE="${GLYPH_DEV_PROFILE_DIR:-/private/tmp/glyph-dev-sandbox}"
else
  PROFILE="${GLYPH_DEV_PROFILE_DIR:-$REAL_HOME/.glyph-dev}"
fi
DEV_HOME="$PROFILE/home"
# A sandbox profile is marked once and stays a sandbox: the marker, not the
# caller's environment, decides, so the wrapper app can never fall back to a
# mirrored home.
SANDBOX_MARK="$PROFILE/glyph-sandbox"
if [ -f "$SANDBOX_MARK" ]; then SANDBOX=1
elif [ "${GLYPH_DEV_SANDBOX:-0}" = "1" ]; then
  [ ! -e "$DEV_HOME" ] || { printf '[glyph-dev] error: %s\n' "$PROFILE is an existing non-sandbox profile" >&2; exit 1; }
  SANDBOX=1
else SANDBOX=0; fi
# WebKit keys localStorage by bundle identifier and ignores HOME, so every
# profile gets its own wrapper identity. These identifiers belong to the dev
# wrappers only; the production bundle identifier is unchanged.
if [ "$PROFILE" = "$REAL_HOME/.glyph-dev" ]; then
  APP="$OUT/Glyph Dev.app"
  BUNDLE_ID="com.akikp.husk.glyph-dev"
  DISPLAY_NAME="Glyph Dev"
else
  SLUG=$(basename "$PROFILE" | sed 's/^\.//; s/[^A-Za-z0-9-]/-/g')
  APP="$OUT/profiles/$SLUG/Glyph Dev.app"
  BUNDLE_ID="com.akikp.husk.glyph-dev.$SLUG"
  DISPLAY_NAME="Glyph Dev ($SLUG)"
fi

say() { printf '\033[2m[glyph-dev]\033[0m %s\n' "$*"; }
die() { printf '[glyph-dev] error: %s\n' "$*" >&2; exit 1; }

bin() {
  # A worktree resolves JS tooling from its parent checkout (see WORKFLOW.md).
  for dir in "$ROOT/node_modules/.bin" "$ROOT/../node_modules/.bin"; do
    if [ -x "$dir/$1" ]; then printf '%s\n' "$dir/$1"; return; fi
  done
  die "$1 not found; run pnpm install --frozen-lockfile in a disposable checkout"
}

# Entries in the real home that must never be shared with the dev profile:
# HUSK-owned state, platform stores re-created below, and shell histories.
is_excluded_home_entry() {
  case "$1" in
    .husk|.husk-*|.glyph-dev|.glyph-dev-*|.cache|Library|.Trash) return 0 ;;
    .zsh_history|.bash_history|.zsh_sessions|.lesshst|.viminfo|.python_history|.node_repl_history) return 0 ;;
    .zcompdump*) return 0 ;;
  esac
  if [ "${GLYPH_DEV_AI_CLI:-0}" != "1" ]; then
    # Signed-in AI CLI credentials stay out unless explicitly opted in.
    case "$1" in
      .claude|.claude.json|.codex|.gemini|.kimi|.kimi-code|.copilot) return 0 ;;
    esac
  fi
  [ "$1" = "$(basename "$PROFILE")" ] && return 0
  return 1
}

is_husk_store() {
  case "$1" in
    com.akikp.husk|com.akikp.husk.*|com.akikp.huskv2|husk|huskv2|app.husk|husk-core-study) return 0 ;;
  esac
  return 1
}

# Link each child of $1 into $2 unless the filter rejects it. Existing
# entries in the profile are kept; nothing in the real home is modified.
mirror_children() {
  local src="$1" dst="$2" filter="$3" entry name
  mkdir -p "$dst"
  for entry in "$src"/* "$src"/.[!.]* "$src"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    name=$(basename "$entry")
    "$filter" "$name" && continue
    [ -e "$dst/$name" ] || [ -L "$dst/$name" ] || ln -s "$entry" "$dst/$name"
  done
}

no_filter() { return 1; }

prepare_profile() {
  [ "$DEV_HOME" != "$REAL_HOME" ] || die "profile home must differ from the real home"
  if [ "$SANDBOX" = "1" ]; then prepare_sandbox; return; fi
  mkdir -p "$DEV_HOME"
  chmod 700 "$PROFILE"
  mirror_children "$REAL_HOME" "$DEV_HOME" is_excluded_home_entry
  # Shared caches (gitstatus, p10k, uv…) stay usable; HUSK's own do not.
  [ -d "$REAL_HOME/.cache" ] && mirror_children "$REAL_HOME/.cache" "$DEV_HOME/.cache" is_husk_store
  # ~/Library holds Tauri app data, caches, logs and WebKit storage.
  if [ -d "$REAL_HOME/Library" ]; then
    mkdir -p "$DEV_HOME/Library"
    local name
    for name in "Application Support" Caches Logs; do
      [ -d "$REAL_HOME/Library/$name" ] && mirror_children "$REAL_HOME/Library/$name" "$DEV_HOME/Library/$name" is_husk_store
    done
    mirror_children "$REAL_HOME/Library" "$DEV_HOME/Library" is_library_store
  fi
  seed_config
}

# Synthetic home: nothing from the real home is linked or copied except the
# powerlevel10k theme code (no personal configuration), so the terminal keeps
# its production prompt structure. Everything below is fixture data.
prepare_sandbox() {
  local h="$DEV_HOME"
  mkdir -p "$h"
  chmod 700 "$PROFILE"
  [ -f "$SANDBOX_MARK" ] || printf 'Glyph Dev sandbox profile. See DEV_PROFILE.md.\n' > "$SANDBOX_MARK"
  mkdir -p "$h/Library/Application Support" "$h/Library/Caches" "$h/Library/Logs" \
    "$h/.config/gh" "$h/.docker" "$h/.kube" "$h/.ssh" "$h/.husk" "$h/projects"
  chmod 700 "$h/.ssh" "$h/.husk"
  [ -f "$h/.ssh/config" ] || printf '# Glyph sandbox: no hosts.\n' > "$h/.ssh/config"
  [ -f "$h/.docker/config.json" ] || printf '{}\n' > "$h/.docker/config.json"
  : >> "$h/.kube/config"
  chmod 600 "$h/.ssh/config" "$h/.kube/config"
  [ -f "$h/.gitconfig" ] || printf '[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[init]\n\tdefaultBranch = main\n' > "$h/.gitconfig"
  if [ ! -f "$h/.zshrc" ]; then
    local theme="$REAL_HOME/.oh-my-zsh/custom/themes/powerlevel10k" f
    if [ -f "$theme/powerlevel10k.zsh-theme" ]; then
      for f in powerlevel10k.zsh-theme powerlevel9k.zsh-theme internal/p10k.zsh internal/icons.zsh \
        internal/worker.zsh internal/parser.zsh internal/configure.zsh gitstatus/gitstatus.plugin.zsh gitstatus/install; do
        mkdir -p "$(dirname "$h/.p10k-theme/$f")"
        cp "$theme/$f" "$h/.p10k-theme/$f"
      done
      sed 's#\$HUSK_USER_ZDOTDIR/theme#$HOME/.p10k-theme#' "$ROOT/design/native/src/prompt.zsh" > "$h/.zshrc"
    else
      printf "PS1='%%F{cyan}%%1~%%f %%F{magenta}❯%%f '\n" > "$h/.zshrc"
    fi
  fi
  if [ ! -f "$h/.husk/config.toml" ]; then
    cat > "$h/.husk/config.toml" <<'TOML'
config_version = 1

[preferences]
darkTheme = "carbon"
showWelcomeOnStartup = false
fontFamily = "iosevka"
terminalFontSize = 14
terminalLineHeight = 1.6
terminalCursorStyle = "block"
terminalScrollback = 50000
TOML
    chmod 600 "$h/.husk/config.toml"
  fi
  [ -d "$h/projects/relay/.git" ] || HOME="$h" GIT_CONFIG_GLOBAL="$h/.gitconfig" GIT_CONFIG_NOSYSTEM=1 \
    "$ROOT/design/phase06/tools/fixture.sh" "$h/projects" >/dev/null
  sandbox_cli_wrappers "$h/.glyph-cli-bin"
}

# Signed-in Claude Code and Codex in the sandbox, only when asked
# (GLYPH_DEV_AI_CLI=1 at launch). One wrapper per CLI hands that program alone
# its own sign-in: Claude Code finds its Keychain item through HOME, and
# Codex's tokens live in CODEX_HOME and rotate when refreshed, so both are used
# in place and never copied. Everything else in the sandbox stays synthetic;
# without the opt-in the wrappers are removed.
sandbox_cli_wrappers() {
  local bin="$1" cli dir target
  rm -rf "$bin"
  [ "${GLYPH_DEV_AI_CLI:-0}" = "1" ] || return 0
  mkdir -p "$bin"
  chmod 700 "$bin"
  for cli in claude codex; do
    target=""
    for dir in "$REAL_HOME/.local/bin" /opt/homebrew/bin /usr/local/bin; do
      [ -x "$dir/$cli" ] && { target="$dir/$cli"; break; }
    done
    [ -n "$target" ] || { say "sandbox: no $cli CLI found; not wrapped"; continue; }
    case "$cli" in
      claude) printf '#!/bin/sh\n# Glyph sandbox (GLYPH_DEV_AI_CLI=1): Claude Code with its own sign-in.\nHOME=%s exec %s "$@"\n' "$(sh_quote "$REAL_HOME")" "$(sh_quote "$target")" ;;
      codex) printf '#!/bin/sh\n# Glyph sandbox (GLYPH_DEV_AI_CLI=1): Codex with its own sign-in.\nCODEX_HOME=%s exec %s "$@"\n' "$(sh_quote "${CODEX_HOME:-$REAL_HOME/.codex}")" "$(sh_quote "$target")" ;;
    esac > "$bin/$cli"
    chmod 700 "$bin/$cli"
  done
}

sh_quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

is_library_store() {
  case "$1" in
    "Application Support"|Caches|Logs|WebKit|HTTPStorages|"Saved Application State"|Cookies) return 0 ;;
  esac
  return 1
}

# One-time copy (never a link) of the user's HUSK preferences so the dev app
# opens with their terminal font, cursor and providers. Secrets are not stored
# in config.toml; Keychain items live under the separate glyph-dev.* service.
seed_config() {
  local real="$REAL_HOME/.husk/config.toml" dev="$DEV_HOME/.husk/config.toml"
  [ -e "$dev" ] && return 0
  mkdir -p "$DEV_HOME/.husk"
  chmod 700 "$DEV_HOME/.husk"
  if [ "${GLYPH_DEV_SEED_CONFIG:-1}" = "1" ] && [ -f "$real" ]; then
    cp "$real" "$dev"
    chmod 600 "$dev"
    say "seeded preferences from ~/.husk/config.toml (copy)"
  fi
  # Open the dev profile in Glyph Carbon. Production defaults are unchanged.
  if [ "${GLYPH_DEV_THEME:-carbon}" != "keep" ]; then
    node -e '
      const fs = require("fs");
      const [file, theme] = process.argv.slice(1);
      let text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "config_version = 1\n";
      const line = `darkTheme = ${JSON.stringify(theme)}`;
      if (/^darkTheme = .*$/m.test(text)) text = text.replace(/^darkTheme = .*$/m, line);
      else if (/^\[preferences\]$/m.test(text)) text = text.replace(/^\[preferences\]$/m, `[preferences]\n${line}`);
      else text += `\n[preferences]\n${line}\n`;
      fs.writeFileSync(file, text, { mode: 0o600 });
    ' "$dev" "${GLYPH_DEV_THEME:-carbon}"
  fi
}

build() {
  [ "$(uname -s)" = "Darwin" ] || die "the app wrapper is macOS-only; use the binary under src-tauri/target/debug"
  local vite tauri overlay
  vite=$(bin vite); tauri=$(bin tauri)
  mkdir -p "$OUT"
  say "frontend → $OUT/dist"
  (cd "$ROOT" && VITE_GLYPH_DEV_PROFILE=1 "$vite" build --outDir "$OUT/dist" --emptyOutDir --logLevel warn)
  overlay="$OUT/tauri.dev.json"
  node -e '
    const fs = require("fs");
    const [conf, dist, out] = process.argv.slice(1);
    const base = JSON.parse(fs.readFileSync(conf, "utf8"));
    const windows = base.app.windows.map((w) => ({ ...w, title: "Glyph" }));
    fs.writeFileSync(out, JSON.stringify({
      build: { frontendDist: dist, beforeBuildCommand: "" },
      app: { windows },
      bundle: { active: false, createUpdaterArtifacts: false },
    }, null, 2));
  ' "$ROOT/src-tauri/tauri.conf.json" "$OUT/dist" "$overlay"
  say "debug binary (real production Rust) — first build can take several minutes"
  (cd "$ROOT" && "$tauri" build --debug --no-bundle --config "$overlay")
  # Record exactly which binary embeds this frontend. A plain `cargo build`
  # writes the same path but loads devUrl (possibly another checkout's dev
  # server), so it must never be wrapped.
  shasum -a 256 "$ROOT/src-tauri/target/debug/husk" | cut -d' ' -f1 > "$OUT/binary.sha256"
  assemble_app
  say "built: $APP"
}

assemble_app() {
  local binary="$ROOT/src-tauri/target/debug/husk" contents="$APP/Contents"
  [ -x "$binary" ] || die "missing $binary"
  [ "$(shasum -a 256 "$binary" | cut -d' ' -f1)" = "$(cat "$OUT/binary.sha256" 2>/dev/null)" ] \
    || die "target/debug/husk was not produced by scripts/glyph-dev.sh build; rebuild"
  case "$APP" in "$OUT"/*) rm -rf "$APP" ;; *) die "refusing to replace $APP" ;; esac
  mkdir -p "$contents/MacOS" "$contents/Resources"
  cp "$binary" "$contents/MacOS/husk"
  cp "$ROOT/design/glyph/icons/icon.icns" "$contents/Resources/glyph.icns"
  cat > "$contents/MacOS/glyph-dev-launcher" <<LAUNCH
#!/bin/bash
# Generated by scripts/glyph-dev.sh — isolated Glyph development profile.
set -e
export GLYPH_DEV_PROFILE_DIR="$PROFILE"
"$ROOT/scripts/glyph-dev.sh" prepare-profile >/dev/null
export GLYPH_DEV_PROFILE=1
export HOME="\$GLYPH_DEV_PROFILE_DIR/home"
if [ -f "\$GLYPH_DEV_PROFILE_DIR/glyph-sandbox" ]; then
  # Sandbox: rebuild the environment from an allowlist so no inherited agent
  # socket, cloud profile or context reaches the app or its shells.
  # GLYPH_DEV_AI_CLI=1: the wrappers prepare-profile wrote for the signed-in CLIs.
  cli_path=""
  if [ "\${GLYPH_DEV_AI_CLI:-0}" = 1 ] && [ -d "\$HOME/.glyph-cli-bin" ]; then cli_path="\$HOME/.glyph-cli-bin:"; fi
  exec env -i PATH="\${cli_path}/usr/bin:/bin:/usr/sbin:/sbin" USER="\$USER" LOGNAME="\$USER" SHELL=/bin/zsh \
    TMPDIR="\${TMPDIR:-/tmp}" LANG=en_US.UTF-8 HOME="\$HOME" \
    GLYPH_DEV_PROFILE=1 GLYPH_DEV_SANDBOX=1 GLYPH_DEV_PROFILE_DIR="\$GLYPH_DEV_PROFILE_DIR" \
    GLYPH_DEV_SANDBOX_CLIPBOARD="\${GLYPH_DEV_SANDBOX_CLIPBOARD:-glyph sandbox clipboard}" \
    GLYPH_DEV_SANDBOX_KEYSTORE="\${GLYPH_DEV_SANDBOX_KEYSTORE:-0}" \
    DOCKER_HOST="unix://\$GLYPH_DEV_PROFILE_DIR/no-docker.sock" DOCKER_CONFIG="\$HOME/.docker" \
    KUBECONFIG="\$HOME/.kube/config" AWS_CONFIG_FILE="\$HOME/.aws/config" \
    AWS_SHARED_CREDENTIALS_FILE="\$HOME/.aws/credentials" GH_CONFIG_DIR="\$HOME/.config/gh" \
    CLOUDSDK_CONFIG="\$HOME/.config/gcloud" AZURE_CONFIG_DIR="\$HOME/.azure" \
    XDG_CONFIG_HOME="\$HOME/.config" GIT_CONFIG_NOSYSTEM=1 \
    /bin/bash -c 'cd "\${1:-\$HOME/projects/relay}" && shift && exec "\$@"' _ \
    "\${GLYPH_DEV_START_DIR:-}" "\$(dirname "\$0")/husk" "\$@"
fi
# Finder/open start apps in /; begin in the profile home like a login shell,
# or in GLYPH_DEV_START_DIR (fixture projects for evidence captures).
if [ -n "\${GLYPH_DEV_START_DIR:-}" ]; then cd "\$GLYPH_DEV_START_DIR"
elif [ "\$PWD" = "/" ]; then cd "\$HOME"; fi
exec "\$(dirname "\$0")/husk" "\$@"
LAUNCH
  chmod +x "$contents/MacOS/glyph-dev-launcher"
  local version
  version=$(node -p 'require(process.argv[1]).version' "$ROOT/package.json")
  cat > "$contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleDisplayName</key><string>$DISPLAY_NAME</string>
  <key>CFBundleName</key><string>$DISPLAY_NAME</string>
  <key>CFBundleExecutable</key><string>glyph-dev-launcher</string>
  <key>CFBundleIconFile</key><string>glyph</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version-dev</string>
  <key>LSMinimumSystemVersion</key><string>10.15</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>
</dict>
</plist>
PLIST
  codesign --force --sign - "$contents/MacOS/husk" >/dev/null 2>&1 || say "ad-hoc signing skipped"
}

running_pids() { pgrep -f "$APP/Contents/MacOS/husk" || true; }

launch() {
  ensure_app
  [ -z "$(running_pids)" ] || die "$DISPLAY_NAME is already running; quit it first"
  prepare_profile
  # open(1) does not inherit this shell's environment; forward the knobs.
  local args=() name
  for name in GLYPH_DEV_SEED_CONFIG GLYPH_DEV_AI_CLI GLYPH_DEV_START_DIR GLYPH_DEV_SANDBOX_CLIPBOARD GLYPH_DEV_SANDBOX_KEYSTORE; do
    [ -n "${!name:-}" ] && args+=(--env "$name=${!name}")
  done
  # The sandbox opens in the background (-g) so automation never takes the
  # operator's focus; input is posted to its process only (DEV_PROFILE.md).
  local previous=""
  if [ "$SANDBOX" = "1" ]; then
    args+=(-g)
    previous=$(frontmost_pid)
  fi
  open ${args[@]+"${args[@]}"} "$APP"
  # tao activates the app once at launch regardless of -g; hand focus back to
  # the operator's app as soon as that happens. The app is remembered by
  # process id, not bundle id: an unbundled `tauri dev` binary can't be
  # activated by id, and an id could resolve to (and launch) an installed app.
  if [[ "$previous" =~ ^[0-9]+$ ]]; then
    local i
    for i in $(seq 1 100); do
      if [ "$(frontmost_bundle)" = "$BUNDLE_ID" ]; then
        osascript -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $previous) to true" >/dev/null 2>&1 || true
        sleep 0.3
        [ "$(frontmost_bundle)" = "$BUNDLE_ID" ] || { say "returned focus to process $previous"; break; }
      fi
      sleep 0.1
    done
  fi
  say "launched $DISPLAY_NAME ($BUNDLE_ID, profile $PROFILE)"
}

frontmost_pid() {
  osascript -e 'tell application "System Events" to get unix id of first process whose frontmost is true' 2>/dev/null || true
}

frontmost_bundle() {
  osascript -e 'tell application "System Events" to get bundle identifier of first process whose frontmost is true' 2>/dev/null || true
}

# Re-wrap when the debug binary is newer than this profile's bundle.
ensure_app() {
  local binary="$ROOT/src-tauri/target/debug/husk"
  [ -x "$binary" ] || die "not built yet; run: scripts/glyph-dev.sh build"
  if [ ! -x "$APP/Contents/MacOS/husk" ] || [ "$binary" -nt "$APP/Contents/MacOS/husk" ]; then
    assemble_app
  fi
}

attach() {
  ensure_app
  [ -z "$(running_pids)" ] || die "Glyph Dev is already running; quit it first"
  exec "$APP/Contents/MacOS/glyph-dev-launcher" "$@"
}

status() {
  echo "worktree     $ROOT"
  echo "app          $APP $( [ -d "$APP" ] && echo '(built)' || echo '(not built)')"
  echo "profile      $PROFILE"
  echo "dev HOME     $DEV_HOME"
  echo "bundle id    $BUNDLE_ID (wrapper only; production stays com.akikp.husk)"
  echo "keychain     $( [ "$SANDBOX" = 1 ] && echo glyph-dev-sandbox || echo glyph-dev).<service> (production service names untouched)"
  echo "sandbox      $( [ "$SANDBOX" = 1 ] && echo 'yes (synthetic home, no integrations, local clipboard)' || echo no)"
  echo "AI CLI auth  $( [ "${GLYPH_DEV_AI_CLI:-0}" = 1 ] && echo linked || echo 'not linked (GLYPH_DEV_AI_CLI=1 to link at next profile prepare)')"
  echo "running      $(running_pids | tr '\n' ' ')"
}

case "${1:-}" in
  build) build ;;
  launch) launch ;;
  run) build; launch ;;
  attach) shift; prepare_profile; attach "$@" ;;
  prepare-profile) prepare_profile ;;
  status) status ;;
  *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
