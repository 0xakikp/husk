#!/bin/bash
# Recreate the neutral Phase 06 evidence profile: production defaults plus the
# documented terminal fidelity settings, the relay fixture, and Carbon.
# Launch:  GLYPH_DEV_PROFILE_DIR=~/.glyph-dev-evidence GLYPH_DEV_SEED_CONFIG=0 \
#          GLYPH_DEV_START_DIR=~/.glyph-dev-evidence/home/projects/relay scripts/glyph-dev.sh launch
# Drive:   GLYPH_BUNDLE_ID=com.akikp.husk.glyph-dev.glyph-dev-evidence design/phase06/tools/drive.sh …
set -euo pipefail
EV="${1:-$HOME/.glyph-dev-evidence}"
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$EV/home/.husk" "$EV/home/projects"
chmod 700 "$EV" "$EV/home/.husk"
cat > "$EV/home/.husk/config.toml" <<'TOML'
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
chmod 600 "$EV/home/.husk/config.toml"
"$HERE/fixture.sh" "$EV/home/projects"
