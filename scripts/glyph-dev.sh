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
# Never touches the installed HUSK app, ~/.husk, its app-data/WebKit stores or
# its Keychain items. Release builds ignore GLYPH_DEV_PROFILE.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/.glyph-dev"
REAL_HOME="${GLYPH_DEV_REAL_HOME:-$HOME}"
PROFILE="${GLYPH_DEV_PROFILE_DIR:-$REAL_HOME/.glyph-dev}"
DEV_HOME="$PROFILE/home"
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
  assemble_app
  say "built: $APP"
}

assemble_app() {
  local binary="$ROOT/src-tauri/target/debug/husk" contents="$APP/Contents"
  [ -x "$binary" ] || die "missing $binary"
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
  for name in GLYPH_DEV_SEED_CONFIG GLYPH_DEV_AI_CLI GLYPH_DEV_START_DIR; do
    [ -n "${!name:-}" ] && args+=(--env "$name=${!name}")
  done
  open ${args[@]+"${args[@]}"} "$APP"
  say "launched $DISPLAY_NAME ($BUNDLE_ID, profile $PROFILE)"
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
  echo "keychain     glyph-dev.<service> (production service names untouched)"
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
