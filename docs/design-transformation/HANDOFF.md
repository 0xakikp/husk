# Live handoff · 2026-12-22 · Phase 06 review checkpoint

**Now:** Phase 06 production integration is complete to its review checkpoint; **stop here** until the operator reviews. Writer: Claude Code (operator confirmed the Codex → Claude Code transition; Astra audits later). Branch `design/transformation` in `/Users/akikp/husk/design-lab.local`. Open this folder directly, not its parent. Read [shared rules](../../AGENTS.md), then [PHASE06.md](PHASE06.md).

**Checkpoints:** af29835 dev launcher and isolation · eeb03c5 Carbon theme · 044c94a Glyph identity and CORE shell · the next docs commit holds evidence, tracker and this handoff. Last implementation commit: 044c94a.

**Launch for review:** `scripts/glyph-dev.sh run`. The first launch creates `~/.glyph-dev` from a copy of `~/.husk/config.toml` set to Carbon. Contract and reset: [DEV_PROFILE.md](DEV_PROFILE.md). Evidence profile: `design/phase06/tools/evidence-profile.sh`, then the launch line in that script's header.

**Evidence:** tsc clean; Vitest 4,200 passed / 2 skipped (baseline 4,187); Rust 215 (baseline 213); coverage 68/150/128 unchanged; round02, updater fixtures and updates.test pass; diff check clean. Native macOS debug captures in `design/review/phase06/{before,after}`; results table in PHASE06 §5. Launch-to-window 3.4–3.8 s and RSS about 140 MB (debug, relative only).

**Findings for the operator:** ⌘1–9 and ⌘T do nothing while Monaco has focus (pre-existing guard, App.tsx:715–719). The palette shows real clipboard and Docker data, which isolation cannot hide (capture rules in DEV_PROFILE). The theme switch through the native select still needs a manual check. Terminal welcome art and AI prompts still say Husk (Phase 07 inventory).

**Automation cautions:** `drive.sh` refuses input unless Glyph Dev is frontmost (operator typing reached the dev terminal once). Check focus before typing text (one scripted line landed in Monaco and was undone; fixture verified on disk). Never resize during region recordings. Review frames before committing media.

**Processes:** No Glyph Dev instance running. Local evidence profile and its WebKit store were deleted after capture (it held clipboard history); recreate with the script. The parent checkout's `pnpm tauri dev` (1430) and installed `/Applications/husk.app` belong to the operator and were left alone.

**Parent work:** main 821c07c keeps uncommitted Home, jobs, settings, header, vitals/storage and work/ changes, untouched. Expect small merges in lib.rs (`mod dev_profile;`) and AppHeader.tsx (brand line next to the parent's Home button).

**Next action:** operator review of PHASE06. Phase 07 needs explicit approval; proposal in PHASE06 §9.

**Open gates:** naming clearance (launcher icons stay HUSK in `src-tauri/icons`), repository migration, signed-upgrade lab, release/signing, VoiceOver/IME/zoom/reduced motion, Windows/Linux, soak, live AI provider. No push, tag, release, version change or installed-app change.
