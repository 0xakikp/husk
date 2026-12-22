#!/bin/bash
# Native evidence for the Glyph Dev window only (never the whole desktop).
#   capture.sh shot OUT.png            window screenshot, no shadow
#   capture.sh record OUT.mov SECONDS  screen recording cropped to the window
# Requires Screen Recording permission for the calling terminal.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
LOCATOR="${GLYPH_WINDOW_ID_BIN:-$HERE/../../../.glyph-dev/window-id}"
[ -x "$LOCATOR" ] || swiftc -O "$HERE/window.swift" -o "$LOCATOR"
read -r id x y w h < <("$LOCATOR" "Glyph Dev.app") || { echo "Glyph Dev window not found" >&2; exit 1; }
case "$1" in
  shot) screencapture -x -o -l "$id" "$2" ;;
  record) screencapture -x -v -V "$3" -R "$x,$y,$w,$h" "$2" ;;
  bounds) echo "$id $x $y $w $h" ;;
  *) sed -n '2,5p' "$0"; exit 2 ;;
esac
