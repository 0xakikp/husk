#!/bin/bash
# Phase 06B evidence driver. Input is posted to one process id (post.swift),
# captures are by window id. Nothing activates either app, so the operator's
# keyboard and frontmost app are never involved.
#   sb.sh glyph|core key CODE [mods]     e.g. key 40 cmd
#   sb.sh glyph|core text "string"
#   sb.sh glyph|core click WX WY [count] window-relative points (not delivered
#                                        to a non-key WebKit window; use press)
#   sb.sh glyph|core press|focus|menu "Name" [nth]  Accessibility action by name
#   sb.sh glyph|core find "Name" | names [ROLE] Accessibility discovery
#   sb.sh glyph|core shot OUT.png
#   sb.sh glyph|core frame [W H]         default 1280x790 at 80,60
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
if [ "$F" != "$PID" ] && ! pgrep -f "husk-core-study|glyph-dev-sandbox" | grep -qx "$F"; then front_bundle > "$STATE"; fi
guard() {
  local f; f=$(front)
  if pgrep -f "husk-core-study|glyph-dev-sandbox" | grep -qx "$f" && [ -s "$STATE" ]; then
    osascript -e "tell application id \"$(cat "$STATE")\" to activate" >/dev/null 2>&1 || true
    echo "sb: $1 activated itself; returned focus to $(cat "$STATE")" >&2
  fi
}
trap 'guard "$WIN"' EXIT
geom() { read -r ID X Y W H < <("$ROOT/.glyph-dev/window-id" "$WIN"); }
cmd=$2; shift 2
case "$cmd" in
  key|text) "$ROOT/.glyph-dev/post" "$PID" "$cmd" "$@" ;;
  # Accessibility actions (Phase 08B, design/phase08b/tools/ax.swift): press or
  # focus a named control in this process only, without activating it.
  press|focus|menu|find|names) "$ROOT/.glyph-dev/ax" "$PID" "$cmd" "$@" ;;
  click) geom; GLYPH_WINDOW_ID=$ID "$ROOT/.glyph-dev/post" "$PID" click $((X + $1)) $((Y + $2)) "${3:-1}" ;;
  shot) geom; screencapture -o -x -l "$ID" "$1" ;;
  record) geom; "$ROOT/.glyph-dev/record" "$ID" "$1" "$2" "${3:-60}" ;;
  frame) osascript -e "tell application \"System Events\" to tell (first process whose unix id is $PID)
set position of window 1 to {80, 60}
set size of window 1 to {${1:-1280}, ${2:-790}}
end tell" ;;
  *) exit 2 ;;
esac
