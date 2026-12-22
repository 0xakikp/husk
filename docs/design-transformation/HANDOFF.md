# Live handoff · 2026-12-23 · Phase 08B partial checkpoint, stopped for review

**Now:**
- Phase 08B is committed locally as a **partial checkpoint, stopped for operator review**. Phase 08C waits for approval.
- Read [PHASE08B.md](PHASE08B.md) for what landed, the security findings, the evidence, the incident and the plan for the remaining items.
- Writer: Claude Code. Branch `design/transformation` in `/Users/akikp/husk/design-lab.local`. Open this folder directly, not its parent. Read the [shared rules](../../AGENTS.md) first.

**Done in 08B:**
- Clipboard privacy.
- zsh suggestion setting, with the session-scoped pause kept and tested.
- Setup Assistant source warnings.
- CORE right dock with adaptive width.
- Working set.
- Ask about this pane.
- Command outline with End jump.
- Workflow from observed commands.
- Editor tab continuation.

**Not started in 08B** (plan in PHASE08B):
- Detached Ask Glyph parity; Task Mode card; approval layouts and navigation.
- Context review; model and provider controls; conversation navigation.
- Pane-specific conversations; adaptive inspector.
- Notes and conversations in the working set.

**Roadmap recorded, not started:**
- [ENGINEERING_ROADMAP.md](ENGINEERING_ROADMAP.md): phases 09–13; native terminal intelligence (one engine, local-first); Astra scope.
- [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md).
- [COMMAND_CENTER.md](COMMAND_CENTER.md): includes Command Composer, Glyph Recall and the audit of the existing autocomplete.
- [EVERYDAY_EXPERIENCE.md](EVERYDAY_EXPERIENCE.md).

**Checkpoints:**
- Phase 06: af29835, eeb03c5, 044c94a, 2069533.
- Phase 06B: up to 3987cb9.
- Phase 07: 25d86da … b87dc39.
- Phase 08A: through b305846 (accepted).
- Phase 08B: a0a1c21 … the docs commit that carries this handoff.

**Launch for review:**
- Sandbox: `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch`.
- Personal dev profile: `scripts/glyph-dev.sh run`.
- Contract and resets: [DEV_PROFILE.md](DEV_PROFILE.md).

**Evidence:**
- tsc is clean.
- Vitest: 330 files, 4,312 passed / 2 skipped.
- Rust: 218.
- Coverage: 68 rows / 150 references / 132 commands (128 + 3 sandbox + `clipboard_signal`).
- round02, updater, updates.test and the diff check pass.
- Captures and one 60 fps recording are in `design/review/phase08b/`.

**Findings for the operator:**
- **Awaiting decision:**
  - Clipboard encryption at rest (a storage migration).
  - Per-pane conversations (a key change).
  - Per-conversation model choice.
- **Not verified natively:**
  - Drag to Manual width and double-click back to Auto.
  - Changing dock side with a draft in place.
  - Pinning from the explorer menu.
  - Focus rings, VoiceOver, IME, zoom and Reduce Motion.
  - Windows and Linux.
- **Pre-existing:** the palette highlighted a wallpaper before the matching file for "README".

**Automation:**
- Sandbox only, through `design/phase06b/tools/sb.sh`: pid-targeted keys, window-id shots, and `record`. Never use region capture.
- 08B lessons:
  - Window-relative clicks did not reach the app, so drive by keys.
  - `⌘⇧T` gives the terminal keyboard focus; then F6 focuses the output rail and Shift+Tab reaches Commands.
  - `⌘⇧L` toggles the chat, and the profile remembers it open. Take a screenshot before typing.
  - The sandbox AI endpoint is `127.0.0.1:1234` and is normally not running.

**Processes:** this session started the sandbox Glyph Dev and quits it at the end. The parent checkout's `pnpm tauri dev` and `/Applications/husk.app` belong to the operator and were left alone.

**Parent work:** main 821c07c keeps uncommitted Home, jobs, settings, header, vitals/storage and work/ changes, untouched. Expect merges in:
- lib.rs: 08B adds `clipboard_guard`.
- App.tsx: 08B adds editor continuation, the working set paths and Ask about this pane.
- GeneralFile.tsx: 08B adds the Suggestions row.
- AppHeader.tsx/.css.

**Next action:** operator review of PHASE08B.

**Open gates:**
- Naming clearance, repository migration, signed-upgrade lab, release/signing.
- VoiceOver/IME/zoom/reduced motion, Windows/Linux, soak, live AI provider.
- No push, tag, release, version change or installed-app change.
