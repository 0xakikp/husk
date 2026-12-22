#!/bin/bash
# Drive the frontmost Glyph Dev window through System Events (needs Accessibility).
#   drive.sh keys "text" | key <code> [modifiers] | combo <char> <modifiers>
set -e
osascript -e "tell application id \"${GLYPH_BUNDLE_ID:-com.akikp.husk.glyph-dev}\" to activate" >/dev/null 2>&1 || true
sleep 0.3
case "$1" in
  keys) osascript -e "tell application \"System Events\" to keystroke \"$2\"" ;;
  key) if [ -n "$3" ]; then osascript -e "tell application \"System Events\" to key code $2 using {$3}"; else osascript -e "tell application \"System Events\" to key code $2"; fi ;;
  combo) osascript -e "tell application \"System Events\" to keystroke \"$2\" using {$3}" ;;
esac
