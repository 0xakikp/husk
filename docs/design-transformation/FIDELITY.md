# CORE · terminal fidelity

[Native comparisons](../../design/review/transformation/index.html) · [Cursor and typing](../../design/review/transformation/fidelity/core/cursor.mp4) · [Pane transitions](../../design/review/transformation/fidelity/core/session.mp4)

## Try the debug build

    cd /Users/akikp/husk/design-lab.local/design/native
    ./target/debug/husk-core-study

To rebuild on this Mac, run `../../../node_modules/.bin/vite build` then `cargo run --offline --locked`. Use the study's temporary relay project, not personal data. A real local shell is **not a sandbox**. Quit to discard the fixture. Ask Husk is offline. No production migration.

## What changed

| Setting | B · previous CORE | A · production renderer and C · refined CORE |
| --- | --- | --- |
| Font | JetBrains Mono 14 | Production fontStack, Iosevka 14 here, normal weight, original bold and glyph fallback |
| Rows | 1.4, compact 1.18 | 1.6 here, independent of Geist/Inter and density |
| Letter spacing | xterm default 0 | unchanged |
| Cursor | implicit block, blink on, fixed mint | validated style and blink, accent from production theme; blinking block here, bar is the unsaved default |
| Color | partial custom palette | buildTerminalTheme; Graphite uses its own palette, not a stored Pitch Black preset |
| Insets | UI pad plus 28 bottom | top/horizontal/bottom 20/24/12, split 4/16/8; FitAddon measures inside |
| Zoom / scrollback | 100% / 15,000 | 110% / 50,000 here |
| Shell | zsh -dfi, single fixed prompt | isolated interactive login zsh, production zshrc, real Git and Powerlevel10k |
| Initial grid | 110 × 24 | 117 × 20 in the same 1280 × 790 window |

The Rust bridge projects only typed display fields from the local TOML on launch. Invalid documents fall back to defaults. No config writes or wallpaper paths. Production validation, fonts and theme are reused. Vite compiles buildTermOptions from src/terminal/registry.ts with preferences injected instead of importing session management. A additionally uses extracted production terminal-host CSS. C uses equivalent study layout rules. Both run in CORE chrome; A is **not** a recording of the live production app. B recreates prior settings in the same host, not a historical binary. Original [04C evidence](NATIVE.md) remains unchanged.

The personal shell gets its breathing room from Powerlevel10k's PROMPT_ADD_NEWLINE and two-line left prompt, not extra PTY output. A and C use a temporary copy of the locally installed theme with a minimal study profile based on those settings. No personal startup files, custom functions, right prompt, instant prompt, gitstatus downloads or real history. VCS indicators and path abbreviation can therefore differ. The wrapper redirects home references, Git config, cache and history into the temporary workspace. It retains syntax highlighting, key bindings and OSC shell hooks; the study doesn't replicate production's full OSC consumers, session restore or keyboard command system. Without the local Oh My Zsh Powerlevel10k installation the wrapper uses its fallback; these recordings require the theme. No fake spacer rows.

## Verification

Run `cargo test --locked --offline` and `../../../node_modules/.bin/tsc --noEmit`. For native checks run the binary with `--capture`, optionally adding `--reference` or `--legacy`. Leave the window alone until it closes. Pass CORE_OUTPUT and quoted CORE_RESULTS JSON to `node export.cjs` to regenerate each profile separately. Temporary WK snapshots can be large. Captures are of the webview only, encoded at 25 fps. Commands are driven through xterm input into the PTY; this is not physical keyboard automation.

16 Rust tests passed, including the appearance filter. TypeScript, Vite and offline debug build passed. Vite warns about chunk size and shared dynamic/static Tauri imports. Native checks cover PTY input, Git status, Unicode, paste, selection, ANSI fixture output, retained terminal identity and scrollback, unchanged appearance across UI settings, split/Focus transitions, palette and chat focus return, note and chat drafts, cancellation and stty agreement at 58 × 13 and 142 × 24. System clipboard copy, IME, physical shortcuts, every theme/font combination, long-duration resource use and a live provider remain unverified.

First prompt in the comparison: 1.00 s for A and C vs 0.20 s for stripped-down B. This includes font loading, a fresh temporary profile and shell initialization. Ten input-to-buffer observations in C were 8–14 ms with an 8 ms polling interval. These are debug observations, not GPU frame timings or a production benchmark.

Final repeat with the scripted inter-command delay excluded: 1.027 s to prompt, 8–13 ms per echo, 40 ms from sending the loop to observing line 2,000 in xterm, 2,016 total buffer lines. The selected last line matched exactly.
