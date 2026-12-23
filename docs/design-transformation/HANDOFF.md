# Live handoff · 2026-12-23 · Phase 08B in progress (autonomous run)

**Authorization (operator, 2026-12-23):** continuous autonomous development through Phases 08B → 08C → 09 → 10A → 10B → 10C → 10D → 11 without routine review stops. Stop at the Phase 12 independent Astra audit gate (prepare evidence only; never mark it complete). Phase 13 (repository migration, public release) stays unauthorized. Security boundaries are unchanged: no push, release, repo or parent-checkout rename, version change, installed-app change, real clipboard history, real dotfiles, real Git/SSH config, production infrastructure, credential exposure, automatic external sign-in, unauthorized billable AI requests, remote install scripts or destructive migrations. Blocked items are documented and skipped, never faked. Decisions needing the operator go in **Pending decisions** below.

**Now:**
- Writer: Claude Code. Branch `design/transformation` in `/Users/akikp/husk/design-lab.local`. Open this folder directly, not its parent. Read the [shared rules](../../AGENTS.md) first.
- Phase 08B is being completed. The partial checkpoint ([PHASE08B.md](PHASE08B.md)) was accepted; the remaining items are landing as focused commits.

**Done in 08B since the partial checkpoint:**
- Input ownership and focus safety (62a8d3b), keyboard width separator (684c766, 7bdebc9), tab ARIA (19d26a7), AX driver (9d122ad, b7ba9ce).
- Clipboard encryption at rest with verified migration (f49cd67), shared Clear confirmation (c17cf18), coverage map (071bdfe). Evidence: `design/review/phase08b/clipboard/README.md`.
- Per-conversation provider/model and conversation scopes (235e3be): `src/ai/conversationModel.ts`, `src/ai/conversationScope.ts`, optional `scope`/`model` on `AiSession`, derived on restore (ids, history, drafts, tasks unchanged). Footer picker is per conversation; provider switch with history asks first; "Make default" is explicit; pinned conversations ignore default changes.
- Pane conversations and scope-grouped navigation (9ce5c56): registry publishes the focused pane's persisted key (`getActiveTerminalPane`); pane chats refuse other panes' output.
- Settings → Connections (9a66c0e): `src-tauri/src/connections.rs` (allowlisted, read-only discovery), `src/connections/connectionModel.ts` (multi-account model), `src/settings/files/ConnectionsFile.tsx`. `disabledConnections` pref hides a connection from pickers without signing out.
- Roadmap records: About page redesign for 08C (87e468e); Linux Secret Service/GNOME Keyring/KWallet for 09; clipboard vault items for Astra.

**Remaining in 08B (in order):**
1. Detached Ask Glyph parity (scope chip, per-conversation model in `ChatWindow`).
2. Task Mode card (CORE; stages from `deriveAiTaskStages`).
3. Approval layouts and navigation (pending runs are composer state; `reviewNavigation.ts`).
4. Context review (extend `ContextInspector`).
5. Adaptive contextual inspector (`WorkspacePanels` `inspected` slot).
6. Notes and conversations in the Working set.
7. Project Lens redesign (discovery + compact states; reuse `projectLens.ts`).
8. Contextual conversation starters (from real local context only).
9. Native verification: Connections, picker review, pane chat, clipboard Clear confirmation, dock; recordings.
10. Docs: PHASE08B completion, EXPERIENCE_MATRIX, PHASE05_TRACKER, known limitations; full regression; checkpoint commit; then 08C.

**Pending decisions (operator):**
- Linux saved clipboard history is unavailable until Phase 09 evaluates Secret Service; Saved behaves like This launch there.
- Pane conversations bind to the pane's persisted history key; if a layout is reset, the conversation remains listed under "Elsewhere".
- Claude Code sign-in on macOS is reported as "Installed" (sign-in not checked) because it lives in the Keychain, which Glyph does not query.

**Checkpoints:** Phase 06 af29835…2069533 · 06B to 3987cb9 · 07 25d86da…b87dc39 · 08A to b305846 · 08B a0a1c21 → latest `git log`.

**Launch for review:**
- Sandbox: `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch` (add `GLYPH_DEV_SANDBOX_KEYSTORE=1` to use the stand-in clipboard key; the synthetic HOME has no keychain).
- Personal dev profile: `scripts/glyph-dev.sh run`.
- Contract and resets: [DEV_PROFILE.md](DEV_PROFILE.md).

**Evidence (latest runs):**
- tsc clean; Vitest full suite 332 files / 4,334 passed / 2 skipped before the conversation work; focused suites after it: ai+terminal 2,235, settings+connections 387.
- Rust 225; coverage 68 rows / 150 refs / 139 commands; round02, updater, updates.test, diff check pass.

**Automation:**
- Sandbox only, through `design/phase06b/tools/sb.sh`: pid-targeted keys, window-id shots, `record`, and AX verbs (`press|focus|menu|find|names`, label `"AXRole::Name"`). Never use region capture.
- ⌘⇧T focuses the terminal; ⌘⇧L toggles the chat; Settings via `press "AXCheckBox::Settings"`, then `focus "Search settings"`.

**Processes:** this session starts and quits the sandbox Glyph Dev. The parent checkout's `pnpm tauri dev` and `/Applications/husk.app` belong to the operator and are left alone.

**Parent work:** main 821c07c keeps uncommitted Home, jobs, settings, header, vitals/storage and work/ changes, untouched. Expect merges in lib.rs (08B adds `clipboard_guard`, `clipboard_vault`, `connections`), App.tsx, GeneralFile.tsx, AppHeader.

**Next action:** item 1 of "Remaining in 08B".

**Open gates:** naming clearance, repository migration, signed-upgrade lab, release/signing; VoiceOver/IME/zoom/reduced motion, Windows/Linux, soak, live AI provider; Astra audit (Phase 12).
