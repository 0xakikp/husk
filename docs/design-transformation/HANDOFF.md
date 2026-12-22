# Live handoff · 2026-12-22 · Phase 08A checkpoint, stopped for review

**Now:**
- Phase 08A (Settings and Appearance Studio) is committed locally and **stopped for operator visual review before Phase 08B**.
- Read [PHASE08A.md](PHASE08A.md) for what landed, the evidence, the defects found natively and the limitations.
- Writer: Claude Code. Branch `design/transformation` in `/Users/akikp/husk/design-lab.local`. Open this folder directly, not its parent. Read the [shared rules](../../AGENTS.md) first.

**Roadmap recorded, not started.** Requirements only; no implementation beyond 08A:
- [ENGINEERING_ROADMAP.md](ENGINEERING_ROADMAP.md): phases 09–13, audit first, Astra scope.
- [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md): onboarding, Terminal Studio, shell independence.
- [COMMAND_CENTER.md](COMMAND_CENTER.md): ⌘K, Ctrl+R, keyboard continuity.
- [EVERYDAY_EXPERIENCE.md](EVERYDAY_EXPERIENCE.md): an everyday capability matrix built from the existing code, with Beautiful Logs as the flagship to enhance rather than replace.

**Approved for 08B, not started:** adaptive side-by-side chat with Auto width, and Working set.

**Checkpoints:**
- Phase 06: af29835, eeb03c5, 044c94a, 2069533.
- Phase 06B: up to 3987cb9.
- Phase 07: 25d86da … b87dc39.
- Phase 08A: the commits after b87dc39, through the docs and evidence commits that carry this handoff.

**Launch for review:**
- Sandbox: `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch`, then ⌘K → "Open settings" → Appearance.
- Personal dev profile: `scripts/glyph-dev.sh run`.
- Contract and resets: [DEV_PROFILE.md](DEV_PROFILE.md).

**Evidence:**
- tsc is clean.
- Vitest: 319 files, 4,263 passed / 2 skipped.
- Rust: 216.
- Coverage: 68 rows / 150 references / 131 commands (128 + 3 sandbox).
- round02, updater, updates.test and the diff check pass.
- Captures and two 60 fps recordings with timing reports are in `design/review/phase08a/`.

**Findings for the operator:**
- **Awaiting review:** the Settings and Studio visuals, compact density geometry, and the Studio's split between window preview and stage.
- **Not verified:**
  - Focus rings (Glyph is never the key window during automation).
  - VoiceOver order, IME and 200% zoom.
  - The OS Reduce Motion setting.
  - Returning to the Settings tab with ⌘1 or ⌘2, which is unit-tested only.
  - Windows and Linux.
- **Flagged for Phase 09:**
  - Clipboard history has no secret filtering.
  - The zsh layer force-disables a user's own zsh-autosuggestions.
  - The Setup Assistant lists some pipe-to-shell install commands. They are copied, never run.

**Automation:**
- Sandbox only, through `design/phase06b/tools/sb.sh`: pid-targeted keys, window-id shots, and `record` for continuous capture.
- Never use region capture. Review every frame before committing.
- Driving lesson: keys typed while the chat is closed go to the sandbox shell. Open the chat first.
- 08A lesson: the focus guard can re-activate the operator's app in the middle of a sequence. Take a screenshot after each palette or tab change before typing, and confirm persisted values in `/private/tmp/glyph-dev-sandbox/home/.husk/config.toml`.

**Processes:** this session started the sandbox Glyph Dev and quits it at the end. No fixture server was used in 08A. The parent checkout's `pnpm tauri dev` and `/Applications/husk.app` belong to the operator and were left alone.

**Parent work:** main 821c07c keeps uncommitted Home, jobs, settings, header, vitals/storage and work/ changes, untouched. Expect merges in lib.rs, App.tsx (08A adds `useEffectivePrefs` and `focusSettings`), AppHeader.tsx/.css and GeneralFile.tsx (08A changes the welcome banner row).

**Next action:** operator visual review of PHASE08A. Phase 08B needs explicit approval.

**Open gates:**
- Naming clearance, repository migration, signed-upgrade lab, release/signing.
- VoiceOver/IME/zoom/reduced motion, Windows/Linux, soak, live AI provider.
- No push, tag, release, version change or installed-app change.
