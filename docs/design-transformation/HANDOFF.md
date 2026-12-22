# Live handoff · 2026-12-22 · Phase 07 checkpoint, stopped for review

**Now:** Phase 07 work is committed locally and **stopped for operator review before Phase 08**. Read [PHASE07.md](PHASE07.md) (what landed, evidence, limitations, awaiting approval, roadmap) and [EXPERIENCE_MATRIX.md](EXPERIENCE_MATRIX.md) (per-experience status). The Settings redesign and Appearance Studio are planned in [SETTINGS_PLAN.md](SETTINGS_PLAN.md) for Phase 08. Writer: Claude Code. Branch `design/transformation` in `/Users/akikp/husk/design-lab.local`. Open this folder directly, not its parent. Read [shared rules](../../AGENTS.md) first.

**Checkpoints:**
- Phase 06: af29835, eeb03c5, 044c94a, 2069533.
- Phase 06B: up to 3987cb9.
- Phase 07: 25d86da through the docs commit that carries this handoff. The last implementation commit is c223acb.

**Launch for review:**
- Sandbox: `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch`, the synthetic profile used for every capture.
- Personal dev profile: `scripts/glyph-dev.sh run`.
- Ask Glyph without a model: run `node design/phase07/tools/fixture-ai.mjs` in the sandbox, then press ⌘⇧L.
- Contract and resets: [DEV_PROFILE.md](DEV_PROFILE.md).

**Evidence:**
- tsc is clean.
- Vitest: 316 files, 4,231 passed / 2 skipped.
- Rust: 216.
- Coverage: 68 rows / 150 refs / 131 commands.
- round02, updater fixtures, updates.test and the diff check pass.
- Captures, 60 fps recordings with timing reports, frame sheets and the CORE comparison are in `design/review/phase07/`.

**Findings for the operator:**
- **Awaiting approval:** the CORE paired width (it would override the saved `aiComposerSideWidth`), the welcome scope preference key, a data model for Working set, and the never-rendered header shimmer (left off).
- **Not verified:**
  - Focused states: Glyph is never the key window during automation.
  - VoiceOver order, real IME and 200% zoom.
  - The OS reduced-motion setting, and a manual theme switch.
  - Tab order from the field into the options row.
- **Remaining gaps:**
  - Detached ChatWindow; Task Mode and the approval strip layout; the Project Lens card; the author line wording.
  - Brand arrival, and a single focus treatment.
  - The split seam; explorer badges and arrow keys.
  - Settings and Studio.

**Automation:**
- Sandbox only, through `design/phase06b/tools/sb.sh`: pid-targeted keys, window-id shots, and `record` for continuous capture.
- Never use region capture. Review every frame before committing.
- Driving lesson: keys typed while the chat is closed go to the sandbox shell. Open the chat first.

**Processes:** this session started the sandbox Glyph Dev and the fixture server and stops them both at the end. The parent checkout's `pnpm tauri dev` and `/Applications/husk.app` belong to the operator and were left alone.

**Parent work:** main 821c07c keeps uncommitted Home, jobs, settings, header, vitals/storage and work/ changes, untouched. Expect merges in lib.rs (dev_profile commands, setup hook and the "Glyph" app menu), App.tsx and AppHeader.tsx/.css.

**Next action:** operator review of PHASE07. Phase 08 (Settings, Appearance Studio, the functional roadmap) needs explicit approval.

**Open gates:**
- Naming clearance, repository migration, signed-upgrade lab, release/signing.
- VoiceOver/IME/zoom/reduced motion, Windows/Linux, soak, live AI provider.
- No push, tag, release, version change or installed-app change.
