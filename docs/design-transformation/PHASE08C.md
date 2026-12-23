# Phase 08C · application-wide experience refinement · complete

Authorised by the continuous development authorization (2026-12-23). Scope: every surface outside the Phase 07–08B work, brought to the CORE language without removing capability, duplicating systems or advertising anything that does not exist. Terminal DNA (typography, spacing, block cursor) is preserved.

## Outcome

Complete under the continuous authorization. Every surface in the table below was reviewed in the sandbox; defects found natively were fixed and re-captured. Remember this fix was removed at the operator's instruction. Full regression at the checkpoint: tsc clean; Vitest 341 files, 4,348 passed, 2 skipped; Rust 225 passed; coverage 68 rows / 150 references / 139 commands; round02, updater, updates.test and the diff check pass. Evidence index: `design/review/phase08c/README.md`.

## Rules applied in 08C

1. **Type floor.** The CORE reference (`design/native/style.css`) sets no text below 11 px. The only exception is the 10 px file-type badge in the tree. 08C applies the same floor: running text, labels, buttons and metadata are at least 11 px. Icon-like badges may stay at 10 px.
2. **Casing.** 11 px uppercase group labels with about 0.11em tracking are CORE's own section label (Explorer header, Settings groups, the transcript's "YOU"); they stay. Uppercase is not used for buttons, running text or titles, and a heading is not both uppercase and below 11 px.
3. **Monospace** is for code, commands, paths, byte counts and terminal output, not for UI prose.
4. **Surfaces** use the popover surface (`--popover`), never `--background` with alpha, wherever content sits over other content.
5. **No fabricated state.** No percentages without a measured quantity, no "connected" without evidence, no placeholder features.
6. **Evidence.** Each surface: a sandbox screenshot before and after, unit tests green, and limits recorded.

## Inventory at start (sub-11 px sizes)

Counts are from `grep` at 53db057. In stylesheets:
- TerminalAiComposer.css 72; App.css 29; TerminalBottomBar.css 19; workflowUi.css 8; aiWorkflowProposal.css 7;
- TerminalNavigation.css, OutputExplorePanel.css and ScreenAiPopover.css 6 each; RememberFixStrip.css 5;
- WelcomeDialog.css and TerminalLogs.css 4 each; workflowLibrary.css and FileExplorer.css 3 each;
- fewer than 3 each in 12 other files.

In Tailwind arbitrary sizes (`text-[<11px]`), 108 in total:
- SftpView 24, TerminalAiComposer 14, FileExplorer 11;
- ModelSwitcher 8, CloudSyncDialog 7, AiTabPanel 7, QuickSwitcher 6;
- fewer in others.

## Surfaces

| Surface | Status | Evidence | Notes |
| --- | --- | --- | --- |
| Ask Glyph composer and menus | Done | `phase08c/01`–`03` | 77df4f5 type floor; a9c2745 UI face for prose, opaque menus. Dots, marker and avatar keep glyph sizes |
| Status bar (TerminalBottomBar) | Done | `phase08c/04` | 74c5d52 (CORE footer is 12 px; menus were 8-10 px); d17fab4 fixed "1 changes" |
| Terminal strips and navigation | Done | `phase08c/05` | 74c5d52. **Decision:** strips stay monospace. They annotate terminal output inside the terminal, so they follow the terminal's typography (terminal DNA); rule 3 applies to UI chrome |
| Explorer, Working set, Editor | Type floor done | `phase08c/06` | 232af8e (destination picker 8-10.5 px). Editor surfaces not yet reviewed natively |
| Git / Source Control | Done (rail) | `phase08c/12`, `15-git-*`, `17-git-diff-gutter` | 8aa0b65: prose upstream state in the UI face; rail diff 52% / 220-460 px (was ~2 patch lines); one-line hunk hint; 3em line numbers; neutral scrollbars app-wide. Expanded diff and review panel not re-reviewed |
| SSH and SFTP | Remotes done; SFTP type floor only | `phase08c/14-remotes`, `15-remotes-after` | b151c42: the browse-SSH button sat outside a min-h-full wrapper, forcing a permanent scrollbar. SFTP needs an SSH fixture to review natively |
| Kubernetes, Docker, Tailscale | Done (empty and setup states) | `phase08c/16-*`, `17-docker-after`, `17-tailscale-after` | 7997690: no-contexts state; unreachable daemon with raw error under Details; missing API key as setup, not error. Populated lists need fixtures (no real clusters are contacted). Ports capture discarded: it listed real host processes |
| Notes / Vault | Reviewed, no change | `phase08c/14-notes` | Empty state is CORE-consistent |
| Saved Fixes, Jobs, Workflows, Timeline | Done | `phase08c/14-workflows`, `14-timeline`, `15-timeline-after` | b151c42: Timeline "clear" text button became a labelled icon so the title no longer truncates. Jobs reviewed (`18-jobs`), no change. Saved Fixes: **removed** at the operator's instruction (see below); its 08C restyle (`25-saved-fix*`, 5bfeb53) is superseded |
| Beautiful Logs | Chrome done | `phase08c/18-logs`, `18-logs-after` | Uppercase mono "LOGS · LIVE" and controls become sentence-case UI face; state reads Live/Paused; the glow on the live dot is removed. Log rows stay monospace (terminal DNA). Feature work (search, export, shared viewer) is Phase 10D |
| Clipboard History | Done | `phase08c/07` | 0c57c8c: theme tokens (meta/footer were #444/#333 on fixed black), UI face, muted CORE label; clip text stays monospace |
| Command Center (palette) | Highlight fixed | `phase08c/10-palette-readme-before`, `-after` | File results arrive after cmdk auto-selects the first row, so the highlight stayed on a wallpaper. It now follows the top result until the person moves it with keys or the pointer. **Open:** weak fuzzy matches (wallpapers for "README") still list; ranking is unchanged |
| Context menus and dialogs | Reviewed | `phase08c/19-git-menu`, `18-jobs`, `24-conversation-menu` | Shared menu primitive is opaque, UI face, 12 px; Jobs dialog unchanged. Conversation-menu actions no longer break inside their buttons. Right-click menus not driven natively (the driver has no secondary click); covered by the shared primitive |
| About Glyph | Done | `phase08c/08`, `09` | 1881e5a and follow-up: approved lockup, brief headline, six shipped principles, real shortcuts only (no ⌘, binding exists), privacy and guide disclosures, real version, existing updater. **Limit:** no third-party acknowledgements file exists, so the page links the MIT LICENSE only; generating notices is a Phase 09 licensing item |
| First-launch onboarding (WelcomeDialog) | Done (returning view verified) | `phase08c/11-welcome-before`, `-after` | UI face, opaque popover, mark plus name instead of the green "GLYPH / WELCOME" kicker, 12–14 px text, path in mono. First-run variant shares the CSS; not captured because it needs a fresh prefs profile |
| Terminal personalization | Reviewed, no change | `phase08c/20-terminal-settings` | Cursor, scrollback and bold settings already follow CORE. The preferences path still reads `~/.husk/config.toml` by contract (storage contracts are not renamed before migration) |
| Home / startup | Startup done via Welcome; Home pending decision | `phase08c/11-*` | This branch has no Home surface. A `src/home/` exists only as uncommitted work in the parent checkout, which this programme must preserve and not merge. **Pending operator decision:** whether that work becomes the Home surface |



## Follow-ups found during 08C (not 08C scope)

- Logs classify the echoed command line as ERROR when it contains the word (`20-terminal-settings` shows `printf '…ERROR…'` tagged ERROR). Structured parsing is Phase 10D.
- Ports lists every TCP listener on the machine, so captures of it expose host process names; evidence for Ports must use a fixture or be redacted (Phase 09 privacy).
- ⌘⇧V does nothing while the Ask Glyph input has focus (Phase 09 shortcut audit).
- Expanded diff, the Git review panel, SFTP and populated Kubernetes/Docker/Tailscale lists need fixtures to review natively.
- While driving the Saved Fixes check, two keystroke batches landed in the focused Ask Glyph input instead of the terminal and were sent to the localhost fixture server (`fixture-ai.mjs`, request #3). No external provider was involved. The driver now focuses `Terminal input` explicitly before typing.

## Remember this fix removed (operator instruction, 2026-12-23)

An explicitly approved exception to preserving every HUSK feature. Dependency audit:

| Touch point | Finding | Action |
| --- | --- | --- |
| Terminal strip (`RememberFixStrip`) in `WorkspacePanels` | Only consumer of the fix store's UI | Removed |
| Terminal context menu "Saved fixes…" (`savedFixesView`) | Dedicated navigation | Removed |
| `registry.ts` run recording (`recordCompletedFixRun`, `clearFixRuns`, per-command output marker) | Existed only to capture runs for fixes | Removed. The marker that was registered on every command is gone too |
| `commandOutputCapture.ts` | `captureCommandOutput` and `boundCommandOutput` had no other consumer; `CommandOutputScopeTracker` is still used for the welcome banner's local/remote check | Capture removed, tracker kept |
| Ask Glyph, Beautiful Logs, command history, Command Center | No dependency on the fix store | Unchanged |
| Settings, shortcuts | None existed | Nothing to remove |

**Saved data.** Records under `localStorage["husk.remembered-fixes.v1"]` are left exactly as they are; nothing reads them at startup, rewrites or deletes them. `src/workflows/legacySavedFixes.ts` reads them with the feature's original validation, including the secret scan. Each valid fix appears in the Command Center under **Saved fixes (legacy)**, only when such records exist. **Review as workflow** stages a normal workflow draft (name, notes, commands, stop on error) for the person to review and save; nothing runs. This consolidates the useful part (a reusable, reviewed command sequence) into Workflows without a replacement feature.

**Tests.** Removed with the feature: `RememberFixStrip.test`, `savedFixesView.test`, `fixMemory.test` and the two capture-bounding tests. Added: `legacySavedFixes.test` (4: data untouched, validation, draft content, no entries without data) and a context-menu regression that "Saved fixes" is gone. `Terminal.savedFixes.test.ts` is renamed `Terminal.contextMenu.test.ts`; its other menu tests are unchanged.

**Native verification** (`26-legacy-fixes-palette`, `26-legacy-fix-draft`, `26-no-fix-strip`). One synthetic record was seeded into the sandbox wrapper's own WebKit storage (bundle `com.akikp.husk.glyph-dev.glyph-dev-sandbox`, never the production app) after backing the database up to the scratchpad. The Command Center listed it under Saved fixes (legacy); Enter opened an unsaved workflow draft with both steps, and nothing ran. A failed `ls` followed by a successful retry showed no fix strip, and no control named Remember or Saved fix exists in the window. After the draft was discarded and the app quit, the stored record was byte-identical (964 bytes). The draft description first ran two sentences together ("verification.Moved") because the field is single-line; the separator is now a space.

## Command failure notification (refinement, 2026-12-23)

Requested after 08C closed and done under the continuous authorization. The legacy strip had a red border, all-monospace text, five equal-weight actions, and the failure repeated in the status bar.

| Change | Detail |
| --- | --- |
| Surface | Neutral `--popover` surface with a subtle border. Red appears only on the failure dot. Sentence-case interface type; monospace only for the command. Kind and "Possible secrets" chips are quiet. |
| Investigate | One primary AI action replaces Explain and Ask AI. **Audit:** Explain sent the output to the provider on click (unless flagged sensitive) and overlapped Ask AI. Investigate attaches the run and output to Ask Glyph with a drafted question; nothing is sent until the person reviews it and presses Enter. Natively, the local fixture received no request (`21`). The focused explainer stays reachable from its other entry points. |
| Retry, Copy, Dismiss | Retry keeps every `retryFailure` safeguard. Copy and Dismiss are icon buttons with labels for assistive technology. Dismiss plays a 140 ms exit and returns focus to the terminal. |
| Status bar | Neutral ("Ready") while the notification shows the failure. Once dismissed, the status bar shows it (`20-after`, `23`). |
| Motion and focus | 160 ms fade and rise in, 140 ms out, none under reduced motion. The notification never takes focus. Typing collapses it, as before. |
| Responsive | Container queries: below 520 px, chips hide and Retry becomes an icon; below 360 px, the exit code hides. |
| Unchanged | Failure detection, `failureStore`, the command lifecycle, the terminal renderer and shell behaviour. Nothing is written into terminal output. |

Evidence: `20-failure-note-before.png`, `20-failure-note-after.png`, `21-failure-investigate.png`, `22-failure-note-narrow.png` (the narrow sidebar overlays the pane, an existing layout behaviour), `23-failure-dismissed-status.png`.

**Command blocks (evaluated for 10A):** the failure actions can be attached to their command's output. The command lifecycle already records each command's start and end (OSC 133 C/D) per pane, and xterm markers can anchor a decoration to the end of a block. Constraints: decorations must stay outside the terminal text (xterm decorations or an overlay, never injected output); they must track scrollback trimming and reflow; and they need a keyboard path. Recommendation: build blocks on the existing markers in 10A, and move this notification's actions onto the failed block once blocks exist, keeping the notification for when the block is scrolled out of view.
