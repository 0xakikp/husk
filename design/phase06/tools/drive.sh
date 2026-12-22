#!/bin/bash
# Drive the frontmost Glyph Dev window through System Events (needs Accessibility).
#   drive.sh keys "text" | key <code> [modifiers] | combo <char> <modifiers> | click WX WY [count] | frame W H
set -e
osascript -e "tell application id \"${GLYPH_BUNDLE_ID:-com.akikp.husk.glyph-dev}\" to activate" >/dev/null 2>&1 || true
sleep 0.3
# Refuse to send input unless Glyph Dev is frontmost, so keystrokes can never
# land in another application if focus changes (e.g. the operator is typing).
front=$(osascript -e 'tell application "System Events" to get bundle identifier of first process whose frontmost is true')
if [ "$front" != "${GLYPH_BUNDLE_ID:-com.akikp.husk.glyph-dev}" ]; then
  echo "drive.sh: frontmost app is $front, not Glyph Dev; input not sent" >&2
  exit 3
fi
case "$1" in
  keys) osascript -e "tell application \"System Events\" to keystroke \"$2\"" ;;
  key) if [ -n "$3" ]; then osascript -e "tell application \"System Events\" to key code $2 using {$3}"; else osascript -e "tell application \"System Events\" to key code $2"; fi ;;
  # click WX WY: window-relative points (top-left of the Glyph Dev window)
  click)
    HERE=$(cd "$(dirname "$0")" && pwd)
    read -r _ x y _ _ < <("$HERE/../../../.glyph-dev/window-id" "Glyph Dev.app")
    CLICK="$HERE/../../../.glyph-dev/click"
    [ -x "$CLICK" ] || swiftc -O "$HERE/click.swift" -o "$CLICK"
    "$CLICK" $((x + $2)) $((y + $3)) "${4:-1}" ;;
  # frame W H: move to the main display at 80,60 and resize (evidence size 1280 790)
  frame) P="first process whose bundle identifier is \"${GLYPH_BUNDLE_ID:-com.akikp.husk.glyph-dev}\""
    osascript -e "tell application \"System Events\" to set position of window 1 of ($P) to {80, 60}" \
      -e "tell application \"System Events\" to set size of window 1 of ($P) to {$2, $3}" >/dev/null ;;
  combo) osascript -e "tell application \"System Events\" to keystroke \"$2\" using {$3}" ;;
esac
