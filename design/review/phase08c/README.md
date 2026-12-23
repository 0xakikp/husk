# Phase 08C evidence

All captures are from the isolated sandbox (`GLYPH_DEV_SANDBOX=1`, HOME `/private/tmp/glyph-dev-sandbox/home`, synthetic `relay` repository, localhost fixture AI only). Window 1280 × 790. Status and decisions per surface: `docs/design-transformation/PHASE08C.md`.

| Captures | Surface | What they show |
| --- | --- | --- |
| 01–03 | Ask Glyph composer and menus | Type floor; workspace menu prose in the UI face |
| 04, 05 | Status bar, terminal strips | Status menu; failure strip stays mono |
| 06 | Tools hub | Type floor |
| 07 | Clipboard History | Theme tokens (captured before the token fix) |
| 08, 09 | About Glyph | Editorial page, real version, shortcuts, footer |
| 10 | Command Center | Highlight stayed on a wallpaper (before) and follows README.md (after) |
| 11 | Welcome | Before and after the CORE pass |
| 12, 15, 17 | Git rail | Upstream prose, larger rail diff, narrower gutter, neutral scrollbars |
| 14, 15 | Remotes, Timeline, Workflows, Notes | Remotes overflow fixed; Timeline title no longer truncates |
| 16, 17 | Kubernetes, Docker, Tailscale, Dev Tools | Empty and setup states |
| 18 | Jobs, Beautiful Logs | Logs chrome before and after (synthetic `printf` lines) |
| 19, 20 | Git menu, terminal settings | Reviewed, no change |
| 21 | Explorer, editor, working set | Working-set meta no longer truncates |
| 22 | Ask Glyph empty state | Before: starters plus five template chips; after: starters only |
| 23 | Context dock | Before (~185 px) and after (34%) |
| 24 | Conversation menu | Actions on one line |
| 25 | Saved fixes (superseded) | Restyle made before the feature was removed |
| 26 | Saved fixes (legacy) | Command Center entry, review draft, no strip after fail and retry |

Not captured: Ports (it lists real host processes), SFTP and populated Kubernetes/Docker/Tailscale lists (need fixtures), expanded diff and review panel, right-click menus (the driver has no secondary click), VoiceOver, zoom, reduced motion, Windows and Linux.

Incident recorded in PHASE08C: during the Saved Fixes check, keystrokes meant for the terminal went to the focused Ask Glyph input and were sent to the localhost fixture server only.
