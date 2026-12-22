# Live handoff · 2026-12-22 · Phase 05 only

**Now:** Local design consolidation, updater repair and cross-agent handoff. Branch `design/transformation` in `/Users/akikp/husk/design-lab.local`. Open this folder directly in VS Code, **not** its parent. Read [shared rules](../../AGENTS.md) first. Confirm prior writer stopped. No concurrent agents.

**Checkpoints:** 316bbcc preserves earlier rounds and preflight, a48b173 local updater, 495b1d2 assets, 34ed1de last implementation (native Carbon, Direction F, command outline and captures). Parent main 821c07c has unrelated uncommitted Home, jobs, settings, shell header, native vitals/storage and work/ changes. Leave them untouched. Design tree expected clean after documentation checkpoint; verify actual status. No implementation running.

**Next:** Phase 05 review gate. After verifying status and approvals, open `design/review/phase05/index.html` with the operator. Check the live Dock using `cd design/native` then `./target/debug/husk-core-study`; see runbook below if a rebuild is needed. Record findings. Do not start Phase 06. Then prioritize accessibility review and authorized signed upgrade lab before any public cutover.

Shared instructions, runbook, design reference and tracker complete. 106 local references resolved; 68 rows and 9 innovations checked. Production Vite build passed in temporary output (chunk warnings; no bundle budget test). Updater fixtures reran successfully. Default routes, session ownership and terminal preferences remain production-owned; preserve Direction F / Obsidian, lowercase glyph, Ask Glyph and Carbon.

**References:** [Design and roadmap](PHASE05.md) · [68 groups, 128 commands, 9 innovations](PHASE05_TRACKER.md) · [review board](../../design/review/phase05/index.html) · [assets](../../design/glyph/README.md) · [build/test/capture](WORKFLOW.md) · [updater](../UPDATER.md) · [rename plan](GLYPH_REPOSITORY_MIGRATION.md). Source: design/native/{main,terminal,chat}.tsx, capture.ts, src/styles/glyph.css, src/updater.ts, scripts/updates.mjs, .github/workflows/release.yml. Real PTY, offline chat; no replacement production shell.

**Evidence:** Production tsc and Cargo check passed; Vitest 4,186 passed, 2 skipped; Rust 213 passed. Signature fixtures, updater and version checks passed. Study tsc/Vite/Cargo built; 16 Rust tests passed. Capture passed after isolating trusted input in automation only (one earlier run received unexpected extra input; origin unknown). See Phase 05 evidence. Parent Node PID 4668 listening on localhost:1430 at inspection, leave alone. No lab server required; capture exited. Recheck before use.

**Open:** Wait for explicit Phase 06 approval. Public naming clearance, repository migration execution, release and signing tests are separate gates. No signing credential available for real upgrade; feed still broken. Live Dock, VoiceOver, multi-platform and soak checks outstanding. No push or install.
