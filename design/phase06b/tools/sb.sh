#!/bin/bash
# Phase 06B evidence driver. Input is posted to one process id (post.swift),
# captures are by window id. Nothing activates either app, so the operator's
# keyboard and frontmost app are never involved.
#   sb.sh glyph|core key CODE [mods]     e.g. key 40 cmd
#   sb.sh glyph|core text "string"
#   sb.sh glyph|core click WX WY [count] window-relative points (not delivered
#                                        to a non-key WebKit window; use press)
#   sb.sh glyph|core press|focus|menu|scroll "Name" [nth]  Accessibility action
#                                        by name (scroll: into view)
#   sb.sh glyph|core find "Name" | names [ROLE] Accessibility discovery
#   sb.sh glyph|core focused             the element with keyboard focus
#   sb.sh glyph|core shot OUT.png
#   sb.sh glyph|core frame [W H [X Y]]   default 1280x790 at 80,60. A window
#                                        other windows cover entirely is hidden
#                                        to WebKit: it stops painting and Glyph
#                                        stops refreshing. Place it so part of it
#                                        shows; this never activates it.
#   sb.sh glyph|core record SECS OUT.mov [FPS]  continuous window-only video
#                                        (ScreenCaptureKit, design/phase07/tools)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
case "$1" in
  glyph) MATCH="profiles/glyph-dev-sandbox/Glyph Dev.app/Contents/MacOS/husk"; WIN=glyph-dev-sandbox ;;
  core) MATCH="target/debug/husk-core-study"; WIN=husk-core-study ;;
  *) echo "app: glyph|core" >&2; exit 2 ;;
esac
PID=$(pgrep -f "$MATCH" | head -1)
[ -n "$PID" ] || { echo "$1 is not running" >&2; exit 3; }
# The sandbox wrapper is the only Glyph target: refuse any other profile.
if [ "$1" = glyph ]; then
  ps -E -p "$PID" -o command= | grep -q 'GLYPH_DEV_SANDBOX=1' || { echo "refusing: not the sandbox profile" >&2; exit 3; }
fi
# Focus guard: some app actions can activate the window (observed when the
# editor opens a file). Remember the operator's app and hand focus back after
# every action, so their physical keyboard never lands in the evidence app.
STATE="$ROOT/.glyph-dev/operator-app"
front() { osascript -e 'tell application "System Events" to get unix id of first process whose frontmost is true' 2>/dev/null; }
front_bundle() { osascript -e 'tell application "System Events" to get bundle identifier of first process whose frontmost is true' 2>/dev/null; }
F=$(front)
# Never record an evidence app as the operator's app (08B: a sandbox pid that
# differed from the matched pid once overwrote the state with the sandbox's
# own bundle, so the guard "returned" focus to the sandbox itself). Nor a
# value that is not a bundle id: System Events answers "missing value" for a
# frontmost process without one, and recording that (10A) made every later
# hand-back fail silently.
#
# The two tests are kept apart (10B): "not a bundle id" is not an evidence
# app. Folding it into the evidence test made the guard "return" focus
# whenever the operator was in an unbundled app (a dev binary run from a
# terminal), taking focus away from it on every call. Such an app is
# recorded by its process id instead, so a hand-back finds it again.
is_evidence_bundle() { case "$1" in com.akikp.husk.glyph-dev.*|*husk-core-study*) return 0 ;; *) return 1 ;; esac; }
is_bundle_id() { case "$1" in ""|*" "*|*[!A-Za-z0-9.-]*) return 1 ;; *.*) return 0 ;; *) return 1 ;; esac; }
is_pid() { case "$1" in ""|*[!0-9]*) return 1 ;; *) return 0 ;; esac; }
FB=$(front_bundle)
if is_pid "$F" && [ "$F" != "$PID" ] && ! pgrep -f "husk-core-study|glyph-dev-sandbox" | grep -qx "$F"; then
  if is_bundle_id "$FB"; then is_evidence_bundle "$FB" || printf '%s\n' "$FB" > "$STATE"
  else printf 'pid:%s\n' "$F" > "$STATE"; fi
fi
guard() {
  local f fb s; f=$(front); fb=$(front_bundle); s=$(cat "$STATE" 2>/dev/null || true)
  { pgrep -f "husk-core-study|glyph-dev-sandbox" | grep -qx "$f" || is_evidence_bundle "$fb"; } || return 0
  case "$s" in
    pid:*) is_pid "${s#pid:}" || return 0
      osascript -e "tell application \"System Events\" to set frontmost of (first process whose unix id is ${s#pid:}) to true" >/dev/null 2>&1 || true ;;
    *) { is_bundle_id "$s" && ! is_evidence_bundle "$s"; } || return 0
      osascript -e "tell application id \"$s\" to activate" >/dev/null 2>&1 || true ;;
  esac
  echo "sb: $1 activated itself; returned focus to $s" >&2
}
trap 'guard "$WIN"' EXIT
geom() { read -r ID X Y W H < <("$ROOT/.glyph-dev/window-id" "$WIN"); }
cmd=$2; shift 2
case "$cmd" in
  key|text) "$ROOT/.glyph-dev/post" "$PID" "$cmd" "$@" ;;
  # Accessibility actions (Phase 08B, design/phase08b/tools/ax.swift): press or
  # focus a named control in this process only, without activating it.
  press|focus|menu|scroll|find|names|value|focused) "$ROOT/.glyph-dev/ax" "$PID" "$cmd" "$@" ;;
  click) geom; GLYPH_WINDOW_ID=$ID "$ROOT/.glyph-dev/post" "$PID" click $((X + $1)) $((Y + $2)) "${3:-1}" ;;
  shot) geom; screencapture -o -x -l "$ID" "$1" ;;
  record) geom; "$ROOT/.glyph-dev/record" "$ID" "$1" "$2" "${3:-60}" ;;
  frame) osascript -e "tell application \"System Events\" to tell (first process whose unix id is $PID)
set position of window 1 to {${3:-80}, ${4:-60}}
set size of window 1 to {${1:-1280}, ${2:-790}}
end tell" ;;
  *) exit 2 ;;
esac
