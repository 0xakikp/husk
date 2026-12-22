# Live handoff · 2026-12-22 · Phase 07 in progress

**Now:** Phase 06B accepted as the workspace foundation (not final design acceptance). **Phase 07 approved 2026-12-22 and in progress** (brief: continuity matrix for visual/interaction/motion, Ask Glyph transformation, motion system, genuine animation capture, 06B follow-ups, Phase 07 functional roadmap; Settings redesign and Appearance Studio planned for Phase 08). Stop for review before Phase 08. Writer: Claude Code. Branch `design/transformation` in `/Users/akikp/husk/design-lab.local`. Open this folder directly, not its parent. Read [shared rules](../../AGENTS.md), then [PHASE06B.md](PHASE06B.md) (discrepancy matrix, evidence, limitations); [PHASE06.md](PHASE06.md) is the prior checkpoint.

**Checkpoints:** Phase 06: af29835, eeb03c5, 044c94a, 2069533. Phase 06B: see `git log` after 2069533 (sandbox isolation, CORE shell structure, responsive yield, branding, evidence and docs commits).

**Launch for review:** `scripts/glyph-dev.sh run` (personal dev profile, Carbon) or `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch` (synthetic sandbox used for every capture). Contract and resets: [DEV_PROFILE.md](DEV_PROFILE.md).

**Evidence:**
- tsc clean.
- Vitest: 312 files, 4,220 passed / 2 skipped (Phase 06: 4,200).
- Rust: 216.
- Coverage: 68 rows / 150 refs / 131 commands (128 unchanged plus 3 debug-only dev_profile).
- round02, updater fixtures, updates.test and diff check pass.
- Captures: `design/review/phase06b/{core,phase06,refined,compare,recordings}`.

**Findings for the operator:**
- **Matrix gaps:** composer docks left (existing `aiLeft` preference, CORE pairs right); explorer lacks TS badges and Working set; 1 px split divider; welcome banner in each pane; palette ranks wallpapers first; composer internals not yet Carbon material.
- **Not verified:** theme switch via Settings select is not driven natively (pid clicks do not land); reduced motion not toggled at the OS level.
- **Pending approval:** AI prompt branding (bucket B).

**Automation:** sandbox only. Use `design/phase06b/tools/sb.sh` (pid-targeted keyboard, window-id captures, focus guard). Never use region capture. Review every frame before committing.

**Processes:** see the final message of the session; the sandbox profile lives at `/private/tmp/glyph-dev-sandbox` (reset steps in DEV_PROFILE). The parent checkout's `pnpm tauri dev` (1430) and `/Applications/husk.app` belong to the operator and were left alone.

**Parent work:** main 821c07c keeps uncommitted Home, jobs, settings, header, vitals/storage and work/ changes, untouched. Expect merges in lib.rs (dev_profile commands and setup hook), App.tsx and AppHeader.tsx/.css (parent's Home button next to the new crumb).

**Next action:** operator visual review of PHASE06B. Phase 07 needs explicit approval; proposed scope in PHASE06B §8.

**Open gates:** naming clearance, repository migration, signed-upgrade lab, release/signing, VoiceOver/IME/zoom/reduced motion, Windows/Linux, soak, live AI provider. No push, tag, release, version change or installed-app change.
