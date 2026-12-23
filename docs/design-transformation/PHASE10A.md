# Phase 10A · AI development workspace and terminal intelligence · in progress

Authorised by the continuous development authorization. Scope: roadmap §2–3 and the [native terminal intelligence](COMMAND_CENTER.md#native-terminal-intelligence-recorded-22-december-2026-during-08b) brief. Priorities come from the Phase 09 [capability matrix](CAPABILITY_MATRIX.md). Evidence: `design/review/phase10a/`.

## 1. One suggestion engine with providers

The original history autocomplete (`useAutocomplete.ts`) is extended, not replaced. `src/terminal/suggestions/engine.ts` owns filtering, ranking and the acceptance contract. Providers only contribute candidates:

| Provider | Source | Notes |
| --- | --- | --- |
| Saved commands | Single-step workflows without input placeholders | Ranked first; shows the saved name. Settings → Terminal → Saved commands |
| This session | `getRecentHistory()` of the pane (secret-filtered, Phase 08B) | Most recent first |
| Shell history | `pty_shell_history`, now re-read at most every 30 s while in use | Fixes "history loads once per mount" |
| Command Composer | `suggestions/commandSpecs.ts` + `composer.ts`: subcommands and flags for git, docker, kubectl, ssh, npm, pnpm, cargo, with descriptions | Local and offline. Runs nothing. Completes the last command of a pipeline or list, skips `VAR=` and `sudo`, and declines open quotes, `$(…)`, backticks, heredocs and unknown subcommands. Settings → Terminal → Command Composer |

Contract kept from Phase 09: every candidate starts with exactly what was typed and is one line. Tab inserts the rest; Enter runs exactly what was typed; ↑/↓ and Esc unchanged. There is no second dropdown, key handler or engine. The phantom-paste guards (3104f81, c2438a4) are untouched.

The dropdown (`AutocompleteBar`) is restyled to CORE: an opaque popover, monospace for the command, interface type for descriptions. It flips above the cursor near the bottom edge, stays inside the window, and never takes focus (mouse-down no longer moves focus out of the terminal).

Native: `01` (subcommands with descriptions), `02` (Tab inserted `git status` and nothing ran), `03` (flags). Tests: `suggestions/composer.test.ts`, `suggestions/engine.test.ts`, `useAutocomplete.test.tsx`.

## 2. One code search engine for people and AI

The matrix found two engines: the native `workspace_search` used by Files search (honours .gitignore, 100k entries, cancellable) and a JavaScript index the AI rebuilt per request (hard-coded ignores, 1,000 files). The AI's `workspace.search` now uses the native engine (`searchCodebaseNative` in `src/ai/codebaseSearch.ts`):
- The four most specific query terms each get a content and a file-name search, in parallel.
- Hits are merged with the previous scoring weights: file name 25, path 10, matching line 3, definition +20.
- The same ignore rules apply, and sensitive file names (`.env*`, credentials, keys) are excluded before anything reaches the model. `protectToolResult` still withholds secret-looking output.
- Coverage reports truncation or a time limit.
- The JavaScript index remains only as a fallback if the native call fails. Cancellation still cancels.

Tests: `codebaseSearchNative.test.ts` (merge, scoring, exclusions, stop words); existing `actionBroker` and `codebaseSearch` suites unchanged. Native: the engine is the one Files search has used since Phase 06 (11 Rust tests). An AI-driven search was not exercised natively, because the local fixture model does not issue tool calls.

## 3. Glyph Recall (Ctrl+R)

- Extends the existing history panel (`TerminalHistory` + `historySearch`). There is no new store and no second history reader.
- `src/terminal/recall.ts` reads this workspace's local Timeline (`command`, `command_failed`; 90 days, up to 2,000 events) each time the panel opens. It shows per-command run counts and the latest outcome.
  - Only exact, non-sensitive and non-redacted Timeline commands count (`readTimelineCommand`).
- Order: Newest first / Best match (existing) / **Most run here**. Ties keep recency order.
- Show: All commands / Run in this workspace / Last run succeeded / Last run failed. These are disabled when the Timeline has no records, for example when recording is off.
- Rows carry a quiet "N runs here" label. "· last failed" uses a muted destructive tint and is hidden below 540 px.
- Selecting an entry still only stages it at the prompt. Nothing executes, and nothing leaves the machine.
- Evidence: `design/review/phase10a/04-recall-outcomes.png` (native sandbox, synthetic relay workspace).
- Not done:
  - Saved commands are not yet listed inside Recall. They appear in inline suggestions (§1).
  - The cwd per command is not recorded by the Timeline today.

## 4. Output budget for edits (P0 blocker from Phase 09)

- `streamChat` previously capped every API reply at 2,048 tokens, which truncated `workspace.write` of any file larger than about 8 KB.
- `ChatConfig.maxOutputTokens` now sets the reply budget, clamped by `outputTokenBudget` to 256–16,384; the default is still 2,048.
- The Ask Glyph composer requests 16,384 only when the user has granted workspace edit access for that conversation. Other paths keep 2,048: follow-ups, `generateOnce`, and conversations without edit access.
- No request is made to verify this; providers bill generated tokens, so the higher cap is a ceiling, not a spend. Subscription CLIs are unaffected because they manage their own limits.
- Pending decision: whether per-model budgets should come from the model registry instead of a single ceiling.

## 5. Command blocks

- Blocks reuse the existing per-command anchors in `TerminalScrollNavigation`: OSC 133 C/D start and end markers, exit code and duration. These already drive jump to command, the command picker and end-of-output jumps. No second block model was added.
- New: a failed command (non-zero exit) gets a 2 px edge rule beside its output rows.
  - It is an xterm decoration in the terminal's left padding: `pointer-events: none`, `aria-hidden`, and no text is written.
  - It is disposed with the command's markers when scrollback trims them.
  - It is capped at 500 rows, and uses `CanvasText` in forced-colors mode.
- Evidence: `design/review/phase10a/05-failed-command-block.png` (native sandbox).
- Deferred:
  - Moving the failure notification's actions onto the block: this needs a keyboard path into decorations. §20 puts Copy and Ask Glyph on the command picker's rows instead, which is that keyboard path.
  - Quick Look of a block's output.
  - Block height does not re-measure after a reflow on resize.

## 6. Reopen Closed Terminal and session recovery

### Audit

- **Registry** (`terminal/registry.ts`):
  - The registry owns each PTY and xterm instance by leaf id.
  - `createSession` returns an existing session.
  - Unmounting only detaches the view; `disposeSession` is the single teardown.
  - `moveLeafToTab` already relies on remounting a live leaf to move it between tabs.
- **Close paths** (`useTerminalTabs.closeTab` / `closeLeaf`): both called `disposeSession` immediately, so nothing could be undone.
- **Persistence:**
  - The pane layout (with current folders and checkpoints) is saved for app relaunch.
  - Opt-in saved output is keyed by a pane's `historyKey`, and closing a pane deletes it. That deletion is a privacy contract and is kept.
  - Relaunch already marks rebuilt panes `restored`, which shows "layout restored · fresh shell" or "output restored · fresh shell".
- **Shortcut audit:**
  - Cmd/Ctrl+Shift+T was bound, undocumented, to "focus the active terminal" (App.tsx).
  - Cmd/Ctrl+T (new tab) and Cmd/Ctrl+Shift+W (close tab) are adjacent bindings.
  - No other binding, menu accelerator or native shortcut uses Shift+T.
  - Decision: Shift+T now reopens. When nothing is waiting to reopen, it falls back to its earlier behaviour, so the old binding isn't lost.
  - Ctrl+Shift+T on Windows/Linux joins the existing pending Ctrl-chord decision (§PHASE09 §8).

### Design

- New `src/terminal/closedTerminals.ts`: a recents list, not a session manager.
  - Close hands the tab (or pane) to it.
  - **Live retention**: the store defers the registry's own `disposeSession` for the retention window. The shell keeps running unseen, so builds, agents and SSH sessions survive an accidental close.
    - Reopening remounts the *same leaf ids* and the Terminal reattaches to the untouched session: same process, output, folder and split layout.
    - `restored` is cleared, so no restore notice claims a fresh shell.
  - **Reconstruction**: after the window ends, the session is disposed exactly as an immediate close (its saved output is deleted). Only title, colour, split shape and ratios, and folders remain, in memory.
    - Reopening creates fresh leaf ids marked `restored`, so the existing notice says "layout restored · fresh shell".
    - Nothing is replayed. Launch folders are local-only (`resolveTerminalLaunchCwd`), so an SSH session is never reconnected.
- **Limits:**
  - Retention: Off / 30 s / 2 min (default) / 10 min.
  - At most 3 live retained terminals; the oldest is ended first. At most 10 remembered entries.
  - Shortening retention ends sessions already past the new deadline.
  - Entries are memory-only: no new storage and no change to `huskv2.session.v1`.
- **Explicit termination**: "End closed terminals now" in the Command Center (with confirmation). With retention set to Off, close ends the shell at once, as before.
- **Command Center**: "Reopen ‹title›" per entry, with hint "running · reattach" or "new shell in same folder", the pane count, and the shortcut on the newest.
- **Undo notification** (Settings → Terminal → closeUndo, on by default): "Closed relay", with Undo for live entries and Reopen for reconstructed ones.
- **Isolation**:
  - A retained session belongs to no tab, so it cannot become the active terminal, Ask Glyph context or a run target.
  - Reopening is always a user action.

### Not done

- Closing a single pane reopens it as its own tab, not back into its former split position.
- There is no quit guard for running terminal jobs in the app today (only Settings and AI-session close handlers). Quitting ends retained shells with the app, exactly like visible ones. A running-jobs quit confirmation is a pending decision.
- Recently closed entries do not survive an app restart (deliberately: no new storage).

### Native verification (sandbox)

- A ticking loop ran in a new tab and the tab was closed at tick 5 (`06-reopen-before-close.png`).
- The Undo notification read "Its shell keeps running for 2 minutes" (`07-reopen-undo-toast.png`).
- About 8 seconds later Cmd+Shift+T reopened the tab with the same process and its output intact: ticks 6–27 had been produced while it was closed, and the status bar showed it running for 26 s (`08-reopen-live-reattached.png`).
- Reconstruction after expiry is covered by unit tests only. It was not observed natively in this pass.

## 7. Next Step Strip removed (operator decision, 2026-12-23)

### What was removed

The standalone NEXT strip shown after successful commands:
- `terminal/NextStepStrip.tsx`, `terminal/nextSteps.ts` and its tests;
- the registry hooks: record on success; clear on failure, restart and dispose; collapse on typing;
- the WorkspacePanels mount;
- `ai/assist.suggestNextCommand`, which only the strip used.

### What was kept

All of these remain and none depended on the strip:
- the separate CommandFollowupBar / `ai/commandFollowup.ts` (Ask Glyph Auto follow-up and AI command result analysis);
- autocomplete, Recall, history, the command outline, Workflows (including the workflow suggestion strip), Ask Glyph, the Command Failure Experience and Task Mode.

No replacement notification was added. `nextStepRemoval.test.ts` locks the removal and the follow-up's presence. The continuity matrix row 17 was updated.

### Rule reuse audit

The strip's deterministic rules are **not** ported into the suggestion engine. Each was checked for target correctness:

| Rule | Target problem |
|---|---|
| kubectl apply/rollout → `rollout status`, `get events` | Keeps `-n` but drops `--context`, `--kubeconfig` and `KUBECONFIG=`, so the follow-up could run against a different cluster than the command it follows. The workload name came from command output. |
| terraform init/apply → validate, plan, output, state list | Ignores `-chdir`, `TF_WORKSPACE` and the cwd at completion. |
| docker compose up → ps, logs | Drops `-f` and `-p`, so it could target a different project. |
| git commit → `git push --dry-run` | Contacts the remote: not a local inspection. |
| git merge/rebase → status/log; package install → test/outdated | Target-safe, but no better than the existing history and Composer suggestions. |

None was scope-aware: on a remote shell they would suggest against the remote host. The useful remainder is already covered by history ranking and Command Composer.

## 8. Quit protection (approved 2026-12-23)

### Entry points

- **Menu Quit (Cmd+Q):** previously the predefined item terminated the app with no check, bypassing even the chat-save guard. It is now a custom "Quit Glyph" item. Rust emits `glyph://quit-requested` to the main window, which runs protection, saves chats and terminal history, then calls `app_quit`. `app_quit` refuses any window except main.
- **Closing the main window:** the existing chat-save close guard now runs protection first.

### What is checked (observed state only)

- Terminal commands between an observed start and completion (`registry.listTerminalWork`). These include commands in retained closed terminals, which are labelled.
- Background jobs that have not exited (`shell_bg_list`). If the list fails, the dialog says the jobs could not be checked.
- Ask Glyph replies still streaming.

Idle shells, including idle retained terminals, never prompt.

### How work is grouped

- **On this computer:** commands, coding agents (claude, codex, aider, gemini and others), jobs and AI replies.
- **Connected to remote hosts:** the dialog states that quitting closes the connection, and that remote work stops unless it runs in tmux, screen or nohup.

### Interaction

- "Keep working" is focused and is also what Escape and an outside click do. "Quit anyway" is the destructive action.
- If saving fails after confirmation, Glyph stays open and says why.

### Native verification (sandbox)

- `sleep 600`, then Cmd+Q: the dialog listed the command (`design/review/phase10a/09-quit-protection.png`).
- Escape: Glyph stayed open and the command kept running.
- Ctrl+C, then Cmd+Q: Glyph quit with no prompt.

### System quit paths (macOS, 2026-12-23; supersedes the earlier limitation)

- **Lifecycle APIs reviewed:**
  - Tauri 2.11's `RunEvent::ExitRequested` fires only for `app.exit` and closing the last window.
  - tao 0.35's AppKit delegate implements `applicationWillTerminate:` (already too late) but not `applicationShouldTerminate:`.
  - Neither sees a `terminate:` sent by the Dock, logout, restart, shutdown or a `quit` Apple Event.
- **Fix (`src-tauri/src/quit_hook.rs`):** at launch, Glyph adds `applicationShouldTerminate:` to tao's delegate class through the Objective-C runtime (`class_addMethod`). This is not swizzling, and if a future tao implements the method itself, Glyph's is not added.
  - **Approved quit, or no main window:** terminate now.
  - **Otherwise:** reply "later" (`NSTerminateLater`), show and focus the main window, and emit the same `glyph://quit-requested` as Cmd+Q.
  - **The window then answers:**
    - nothing running: quits at once, so logout is never held up by an idle Glyph;
    - Quit anyway: `app_quit` replies yes;
    - Keep working, or a failed save: `app_quit_cancel` replies no, and macOS stops the logout or restart with its own notice.
  - Tauri IPC and the dialog keep working while AppKit waits in its modal run-loop mode; this was verified natively.
- **Native verification (sandbox, `quit` Apple Event sent to the sandbox wrapper's bundle ID; the same `terminate:` path as Dock Quit and logout):**
  - Idle: quit immediately.
  - `sleep 600`: the protection dialog appeared while the Apple Event waited (`32-system-quit-protection.png`).
    - Keep working: the sender received "User cancelled (-128)", Glyph stayed open and `sleep` kept running.
    - Quit anyway: the event succeeded, Glyph quit and `sleep` ended.
  - Cmd+Q still quits an idle Glyph.
- **Not exercised natively:** an actual Dock menu click (needs a real pointer) and a real logout or restart (disruptive on the test machine). Both go through the same `terminate:` selector and are listed for Astra.
- **Other platforms:** Windows end-of-session (`WM_QUERYENDSESSION`) and Linux session end are not hooked. Tauri exposes neither, and both platforms give an app only seconds and no modal UI during a session end. This is a genuine limitation, recorded for Phase 11.

## 9. Ask Glyph visual fidelity pass and response provenance

Compared against the CORE prototype (`design/review/transformation/core/ask.png`) and the native study at 1380×850. The shared composer and conversation store serve every surface; no new chat implementation.

- **Conversation library** (`src/ai/AiTabPanel.tsx`, `.css`): single-line sans titles that use the full row; the preview moved to the tooltip and screen-reader text. Rename, archive and delete overlay the row on hover or keyboard focus (always visible on touch). Automatically created empty chats are under a collapsed **Not started (n)**; a draft, a task or the current selection keeps a chat in the main list. Search, scopes, archive and the resizable sidebar are unchanged.
- **Reading** (`FullChatTranscript.css`): in the full workspace the question is a left-ruled heading with "You" and its time beside it; Copy and Reuse float at the top-right on hover or focus. Font-size preferences are never overridden (existing invariant).
- **Response provenance:** `describeResponseProvenance()` reads only the trace saved with a reply:
  - model and provider;
  - mode (API or signed-in subscription);
  - access (read-only, reviewed changes, or auto-apply, with an explanation; older replies say edit access wasn't recorded);
  - workspace name and full path, or SSH host and path;
  - each context source with its size;
  - tools with their state;
  - omitted history.

  The action row shows `model · mode · n sources`, then Details, Copy, Save note and Ask again. Details opens `ResponseDetails`, which every surface shares. Its text is selectable, and it scrolls into view. The duplicate model label in the message head is gone when a trace exists. The newest reply keeps its actions visible; earlier replies reveal them on hover or focus.
- **Detached window** (`ChatMessage.tsx`, `ChatWindow.tsx`, `useChatWindow.ts`): the same summary and details, with Copy, Save note and Ask again:
  - Save note sends `save-note` with a transcript index. The main window re-checks that it is a finished reply, docks, and opens Vault capture.
  - Ask again resends the preceding question through the existing checked `send` path, and is hidden while busy or blocked.
  - Only described provenance crosses windows, never raw context. User messages still carry only role and text.
- **Fix:** WebKit leaves a column-flex scroller's bottom padding out of the scrollable area, so the latest reply's action row was clipped under the transcript edge (visible in the before shot). A trailing `::after` spacer fixes it.
- **Tests:** `responseProvenance.test.ts` (5), detached reply actions (2), save-note mapping (1). Two tests now follow relocated rules: the snippet test scopes to the snippet's own Copy button, and the reveal-animation assertion moved to `ResponseDetails.css`.
- **Evidence:** `design/review/phase10a/10-ask-glyph-before.png`, `11-ask-glyph-after-carbon.png`, and `12-ask-glyph-details-{carbon,graphite,amoled,light}.png` (expanded details in each appearance, synthetic sandbox).
- **Follow-up (operator review of 5c20fd9):**
  - **Two-line titles:** titles wrap to two lines; the full name and preview stay in the tooltip.
  - **Pinned conversations:** an optional, additive `pinned` flag. Older archives load unpinned; only a literal `true` is kept; older builds preserve the field. Pinning never changes recency (`updateExistingSession(..., { keepRecency: true })`). A Pinned group sits at the top; Pin and Unpin are in the row actions, and the row's accessible name says "pinned".
  - **Workspace grouping (evaluated and shipped as an option):** a "Group by workspace" toggle (`aiSidebarGrouping`, default date) groups by folder or SSH host with the full path in the group title, keeping recency order inside each group.
  - **Latest response overlap:**
    - The control now appears only more than 120 px from the end (following still uses 40 px), so it never covers the newest reply.
    - A reopened conversation follows once more after late layout.
    - Details revealed on an earlier reply keep clear of the control.
    - The earlier "overlap" capture had expanded an older reply, because identical fixture labels made the accessibility press hit the first match.
  - **Detached window:** the action row wraps at the 240 px minimum width.
- **Native evidence (synthetic sandbox):**
  - Screenshots: `13-ask-glyph-pinned-two-line.png`, `14-ask-glyph-details-clear-of-latest.png`, `15-ask-glyph-reopens-at-end.png`, `16-ask-glyph-parity-docked.png`, `17-ask-glyph-parity-detached.png`, `18-ask-glyph-detached-save-note.png` (Save note in the detached window docks and opens Vault capture in Glyph).
  - Recordings in `recordings/`: `ask-glyph-switch`, `-search`, `-resize` (keyboard on the separator), `-streaming`, `-dock-streaming`, `-detached-save-note`.
- **Not shown natively:**
  - Hover-revealed row actions. Synthetic pointer events do not reach the webview, and a keyboard-focus recording showed no visible change. The reveal is covered by CSS and tests only.
  - Expanding Details inside the detached window. Covered by tests.

## 10. Theme identity and visual parity (first pass)

- **Before:** the CORE shell (`GlyphCarbonShell.css`) and the Ask Glyph treatment (`GlyphAskCarbon.css`), about 120 rules, along with the Glyph primitives, required dark Carbon. Graphite, AMOLED and Light fell back to the legacy styling.
- **Now:** `windowChrome.ts` sets `data-glyph` to the appearance (`carbon`, `graphite`, `pitch-black` or `light`), and every CORE rule is scoped to `:root[data-glyph]`.
  - Geometry, motion and typography (Geist) are shared. The Interface font setting still overrides typography.
  - Colours come from per-appearance material tokens in `glyph.css`, plus semantic tokens for selection, the Ask panel, code, the field and its edge and ring, chips, placeholder, accent hover, stop hover, warning and its surface, and the panel edge.
  - Carbon keeps its Phase 05 values as the default block.
- **Appearances:**
  - **Graphite:** stays cool slate.
  - **AMOLED:** keeps true black for the canvas, chrome and Ask panel; hairlines on the field and panel provide the hierarchy.
  - **Light:** a paper appearance (white reading surface, cool paper chrome, a deepened accent with white ink, hairline edges), not an inversion.
  - Outside Carbon, accent-derived tokens follow the personal accent.
- **Legacy Light block:** the Light composer block in `TerminalAiComposer.css` (with `!important` rules) is now scoped to `:not([data-glyph])`, so it no longer overrides CORE.
- **Tests:** `glyphAppearances.test.ts` checks that each appearance has the complete token set. It also checks WCAG AA for every rendered text pairing with six accents, including white and black, plus AMOLED black and the Light rules. The scope tests now forbid literal colours in the CORE files.
- **Evidence:** `19-theme-core-{carbon,graphite,amoled,light}.png`: native, 1380×850, Ask Glyph full layout with the Files sidebar and Working Set. These double as the "before" captures for the sidebar and Working Set refinement.
- **Not yet covered (next passes):**
  - per-appearance tuning of ANSI palettes and cursor;
  - Monaco selection outside Carbon;
  - Logs, Settings and popovers reviewed one by one in each appearance;
  - hard-coded emerald and violet icon colours in the chat list.

## 11. Workspace sidebar and Working Set refinement (first pass)

- **Reference:** the native CORE prototype (`design/native/main.tsx` `aside`, `style.css` `.identity`, `h3`, `.tree`, `.bottom`) puts the Working Set as a quiet group at the foot of the same sidebar, with tree-style rows.
- **Audit of existing support, before adding anything:**
  - pinned files (file bookmarks), open editor tabs, recent files (palette history) and changed files (git status);
  - pinned and recent notes, and this folder's conversations.
  - Active tasks are not part of the Working Set. Task Mode keeps its own surface, so none were added (no competing navigation).
  - Records were already de-duplicated across groups, and empty groups were already hidden.
- **Changes:**
  - **Headings:** sentence case, with no tracking, for "Files", every sidebar panel title, the Remotes sections and "Working set" (12 px, 560, secondary colour). The total count shows only while the section is collapsed.
  - **Collapse:** remembered across launches (`husk.workingSet.collapsed`, additive), with a chevron.
  - **Category labels and icons:** 11 px, unfaded, aligned to the tree's icon column (22 px), which rows also share.
  - **Rows:** use the tree's row height (`--glyph-node`), radius, hover and selection (`--glyph-selection`, accent name); the file name keeps its width and the folder hint gives way first.
  - **Git status:** a compact code (M, A, D, R, U for untracked, ! for conflict) on any changed file in any group. The full label is the tooltip and accessible description, and "Modified"-style text is no longer printed.
  - **Conversations:** a chat icon, and no permanent message count (it is now the accessible description).
  - **Row action:** hover or focus reveals one action, Pin, or Unpin for a pinned file. It is always visible on touch.
- **Evaluated, not shipped:**
  - **An adjustable split between explorer and Working Set:** rejected for now. The section sizes to content up to 40 % and scrolls, collapse is remembered, and a second resize handle beside the sidebar-width splitter would compete with it.
  - **Per-category collapse:** not needed at the current caps (4–6 rows per category).
- **Tests:**
  - model: compact codes on every group, folder detail, the message count as data;
  - component: persistence, count only while collapsed, Pin from a row, no printed labels or message counts;
  - the existing grouping and removal tests are kept.
- **Evidence (native, 1380×850, scaled from 2× capture):**
  - `19-theme-core-*.png` (before);
  - `20-sidebar-after-{carbon,graphite,amoled,light}.png`;
  - `21-sidebar-before-after-all-themes.png` (each pair: before left, after right).
- **Not covered yet:** a workspace identity header beyond the shared CORE rules, and the hover-revealed Pin captured natively (synthetic pointer events do not reach the webview; covered by tests).

## 12. Theme identity across application surfaces

- **Terminal (`terminalTheme.ts`):**
  - **Carbon:** its own warm green-grey ANSI family, foreground `#e6e8e6`, and a mint-tinted selection, on the `#101213` well.
  - **Graphite:** keeps the original cool palette.
  - **AMOLED:** the default palette is softened for true black (foreground `#d4d9df`, plus an ANSI black that still reads as a block). Saved AMOLED presets are unchanged.
  - **Light:** ink `#1b2530` on paper, with a green-tinted paper selection.
  - **Cursor:** it stays the personal accent, but if that accent would fall below 3:1 on the surface (a pale accent on Light, a near-black one on AMOLED), it is moved toward the text colour until it clears 3:1 (`readableCursor`).
- **Editor (`monacoEnv.ts`):**
  - Selection and cursor are per appearance: Carbon `#304038` and mint; Graphite steel blue `#2a4560`; AMOLED `#1f2d3a` with cool ink; Light green paper `#cfe0d5` with a deep green cursor.
  - Every appearance also gets an active line-number colour.
- **Chat list:** the active row icon follows the appearance accent instead of a hard-coded emerald or violet. The terminal badge uses the chip material, in sentence case.
- **One heading voice:** Source Control groups, Settings navigation groups and Appearance section heads are now sentence case, without tracking, at 12 px.
- **Superseded tests updated:** the older rules that Carbon changes only the terminal well, and that the editor never sets its own cursor or selection, are replaced by identity tests. These require four distinct editor selections, cursor contrast of at least 3:1, Carbon's own ANSI family and readable-cursor fallbacks. The personal-accent and session-continuity guarantees are kept.
- **Native evidence (sandbox, 1380 px wide):**
  - `22-theme-surfaces-{carbon,graphite,amoled,light}.png`: terminal with an ANSI and Git colour test, editor, Source Control, and the Command Center.
  - `23-theme-settings-light-amoled.png`: Settings in Light and AMOLED.
- **Remaining for Astra review:**
  - Logs and Task Mode in each appearance;
  - semantic Tailwind status colours elsewhere (93 raw uses, mostly success, error and warning), which are left as they are because they carry meaning;
  - the hover interactions listed in HANDOFF.md.

## 13. Approved queue: shortcut, split restore, retained activity, pin order, reply budgets

- **Ctrl+Shift+T conflict test (`isReopenClosedShortcut`, `reopenShortcut.test.ts`):**
  - **macOS:** ⌘⇧T only. Ctrl+Shift+T goes back to the shell (readline ^T, transpose), the same fix the Phase 09 audit made for unshifted chords.
  - **Windows and Linux:** Ctrl+Shift+T, matching VS Code and browsers. The Windows key is excluded, since the OS owns it. Alt is excluded too, because AltGr arrives as Ctrl+Alt.
  - Tests cover: no collision with new tab (⌘T or Ctrl+T), with Shift+T typing, or with the ⇧W, ⇧A and ⇧L chords; the physical key under other layouts and IMEs; and one binding, documented in Keyboard Shortcuts.
  - Known expectation difference: GNOME Terminal and Windows Terminal use Ctrl+Shift+T for "new tab". Glyph follows the reopen convention, and with nothing to reopen it focuses the terminal as before.
- **Split-pane restore (`paneRestore.ts`):**
  - A closed pane records its tab, its sibling subtree, the split direction, its side and the ratio.
  - **Reopen:** puts it back exactly when the sibling is intact; splits it in beside a surviving sibling pane when the layout changed; otherwise opens a new tab.
  - Live retention reattaches the same shell, and reconstruction uses fresh shells in the same position. A pane is never duplicated.
  - **Native:** `24-reopen-split-pane-in-place.png` shows split, closed (with the Undo notice) and reopened in place with focus.
- **Retained sessions in the activity experience:** Background jobs lists "Closed terminals still running", with the time remaining, Reopen and a confirmed End.
  - It uses the existing store, adds no storage, and does not list ended entries.
  - **Native:** `25-retained-terminal-in-background-jobs.png`, then `26-reopen-from-background-jobs.png`, where Reopen restored the pane into its split.
- **Context Bar custom pin ordering:**
  - Pins keep the person's order. Pins saved earlier were stored in catalogue order, so they read back unchanged.
  - The bar shows pinned entries in pin order. A pinned entry's popover offers Move left and Move right; in the menu's Pinned list, Alt+↑/↓ reorders.
  - Workspace-specific pins reorder only themselves.
  - Native reordering is not yet verified (see HANDOFF.md).
- **Reply budgets (`outputBudget.ts`), decoupled from edit access:**

  | Task | Budget | When |
  |---|---|---|
  | conversation | 2,048 (superseded by §14: 4,096) | default |
  | analysis | 8,192 | reviews, audits, architecture or "explain how…" requests, or Task Mode, when real code context is attached or a workspace is selected |
  | edit | 16,384 | edit access granted |

  - The hard ceiling stays 16,384, and a model's own limit lowers it when known. Subscription CLIs get no budget (they manage their own).
  - Each reply records its limit and reason, shown as "Reply limit" in Details. Older replies show nothing.
  - No provider call is made to decide the budget.

## 14. Adaptive reply budgets, reply length preference, Logs and Task Mode appearance

- **Budgets are adaptive defaults, not fixed caps (`outputBudget.ts`).**
  - The default reply room scales with what was asked:
    - conversation: 4,096;
    - detailed or analytical requests: 8,192;
    - edits: 16,384.
  - Detailed technical questions now qualify for 8,192 even with no code attached. A request qualifies on its wording (architecture, trade-offs, step by step, in depth, design, migration, root cause and similar) or when the prompt is 600 characters or longer.
  - Conversation went from 2,048 to 4,096. The §13 test value that encoded 2,048 was updated, and that change is recorded here.
- **Reply length preference (Settings → AI → Models).**
  - Choices: Concise, Adaptive (the default) or Extended. It is stored as `aiReplyLength` in `[preferences]`.
  - **Concise:** 2,048 for conversation and analysis. Edits keep 16,384 so diffs are never cut short.
  - **Extended:** 16,384 for every reply. The copy says it can cost more on per-token providers.
  - **Limits still apply:**
    - the 16,384 ceiling and a model's own limit always win;
    - subscription CLIs manage their own budgets;
    - no provider call is made to choose a budget;
    - each reply's Details shows the limit and why (for example "Detailed or analytical request · Extended replies preference").
  - **Native:** `27-reply-length-preference.png`. Choosing Extended wrote `aiReplyLength = "extended"` to the sandbox config, and choosing Adaptive wrote it back.
- **Logs:** the panel was already fully tokenized.
  - **Native:** `28-logs-four-appearances.png` (Carbon, Graphite, AMOLED and Light).
- **Task Mode:**
  - **Card:** now uses each appearance's field material and edge, with the CORE accent left rule.
    - Paused status and the review stage use the appearance's warning tone (`--glyph-warn`) instead of a fixed amber.
    - Actions use chip material, and the primary action uses accent with ink.
  - **Task strip:** sentence-case "Running" and "Complete" with no letter tracking, in accent and text tones instead of fixed emerald. Stop uses the destructive tone on hover only.
  - **Not yet verified natively:** the Task Mode card needs a live supervised task with a real provider, as does the task strip, so both are recorded as an outstanding native check.

## 15. Language-server evaluation, code symbols and project understanding

### Evaluation

| Option | What it gives | Cost and risk | Decision |
|---|---|---|---|
| Monaco's bundled workers (TS/JS, JSON, CSS, HTML), as today | In-file syntax, diagnostics and completion for open files. No project resolution: no tsconfig, no `node_modules` types, nothing for files that are not open. | Already shipped and offline. | Keep. |
| Declaration index over the existing code index (built, below) | Workspace "go to symbol" and a project outline for AI, in 13 languages. | Reads nothing new and executes nothing. Approximate: no references, types or imports. | Ship now. |
| Native LSP bridge: Rust spawns a server already installed on PATH (typescript-language-server, rust-analyzer, pyright, gopls) over stdio, and Monaco talks to it through a thin JSON-RPC adapter | Definitions, references, rename, project diagnostics and hover types: VS Code-level intelligence. | Servers run project code (tsserver plugins, build scripts, proc macros), so this needs workspace trust. Memory: rust-analyzer can use gigabytes. Process lifecycle on tab and workspace change. Remote workspaces need the server on the remote host. Never installed automatically (security boundary). | Next candidate (10B/10D): opt-in per workspace, detected servers only, TypeScript and Rust first. |
| Tree-sitter grammars (WASM) | Accurate outlines and folding with no execution. | About 0.3–1 MB a grammar and a loader. | Defer. Adopt only if the declaration index proves too approximate. |

**Decision (resolved 2026-12-23):** the recovery brief approved the language-server architecture for all 26 languages, with workspace trust, no automatic installs and the fallbacks kept. The native bridge row above is built in §17, which also records why Monaco's bundled client was not used.

### Built

- **Declarations (`src/code/symbols.ts`):**
  - Declarations are recognized from syntax for TS/JS (including Vue, Svelte and Astro), Python, Rust, Go, Java, Kotlin, Scala, C#, Swift, Ruby and shell.
  - Each symbol records its kind, line and export status, plus its enclosing class, struct or impl.
  - Comments are skipped, and so are control-flow look-alikes and overlong lines. A file yields at most 400 symbols.
  - Symbols are cached per indexed file, and the cache follows the index's existing invalidation.
- **Go to symbol:** the palette's `code:` scope (also `sym:` and `symbol:`) lists up to 8 matching declarations under "Symbols", ahead of the ranked code matches. Choosing one opens the file at that line.
  - **Ranking order:** exact, then prefix, then camel-case or snake_case initials (`utt` finds `useTerminalTabs`), then substring, then subsequence.
  - **Adjustments:** exported and top-level declarations rank higher; tests and build output rank lower.
- **Project understanding:** Project Lens adds an outline of exported declarations (at most 2,500 characters, without tests), but only when Glyph already holds a fresh code index for that root.
  - Project Lens itself still never crawls the workspace or reads extra files.
  - The index already excludes `.env*`, keys and lockfiles. The outline contains names, never file contents.
- **Tests:** `src/code/symbols.test.ts`, a palette test in `useLauncherItems.test.ts`, and a declarations test in `projectLens.test.ts`.

## 16. Settings takes the sidebar's room (operator request, 2026-12-23)

- **Behavior:** while Settings is the active surface, the expanded workspace sidebar yields and the rail stays. Leaving Settings brings back the same panel: same tool, width, file tree, selection and scroll, because hidden panels stay mounted.
  - A sidebar that was already closed stays closed.
  - The rail or the header toggle can still show the sidebar inside Settings, until Settings is left.
- **Implementation:** reuses the existing derived yield (`sidebarYields`, the narrow split-pane rule).
  - The stored open state and the saved preference are never written.
  - Compact layouts are excluded, since they use the overlay.
  - No terminal, editor, job or AI task is touched.
- **Motion:** the existing CORE reveal (`glyph-sidebar-in`, Glyph panel timing) plays when the panel returns. Reduced motion, and motion turned off, zero that timing.
- **Native (sandbox):**
  - `30-settings-sidebar-yield-restore.png`: Source Control open, then Settings full-width with the rail kept, then Source Control restored.
  - Three repeated cycles with Files kept the expanded `src` tree.
  - A sidebar hidden before Settings stayed hidden afterwards.
  - Pressing Source Control on the rail inside Settings showed the panel with Settings still open.
  - At 1000×720 the sidebar yielded and returned.
  - `31-settings-sidebar-yield-all-appearances.png` shows Carbon, Graphite, AMOLED and Light.
  - The reveal animation itself was not recorded. Scroll restoration is assumed from the panels staying mounted, not measured.
- **Native, symbols:** `29-go-to-symbol.png`. `code: cache` lists the `cache` constant under Symbols ahead of code matches, and Return opened `src/cache/index.ts`.

## 17. Language servers in trusted folders (approved architecture, 2026-12-23)

Glyph can now use language servers that a person has already installed. A server runs only in a folder they trusted in a native dialog, only for local files they open, and never gets installed by Glyph. The declaration index (§15) and Monaco's own workers stay as the fallback: when no server is installed, enabled or trusted for a file, the editor behaves exactly as before.

### Decision review: Monaco's bundled client

Monaco 0.55.1 ships an LSP client (`esm/external/monaco-lsp-client`). It was evaluated again against the source and not adopted, because it does not fit Glyph's boundaries:

| Behavior in 0.55.1 | Why it does not fit |
|---|---|
| `initialize` sends `rootUri: null` and `processId: null`. | Project-aware servers (rust-analyzer, gopls, the Kotlin server) need a workspace folder. Without a process id, a server cannot notice that Glyph has gone. |
| It syncs every model, including each new one from `onDidCreateModel`. | Notes, diff views, previews, remote tabs and AI scratch models would all reach the server. Glyph sends only local file tabs inside the trusted folder. |
| Document URIs are lowercased for lookup. | Case-sensitive paths collide, and answers can map back to the wrong file. |
| Providers register under the server's document selector, or `*` when there is none. | They would answer for every model, and would duplicate Monaco's TypeScript, JSON, CSS and HTML workers. |
| It has no lifecycle, trust or review hooks. | There is no lazy start, idle stop, crash backoff or per-folder scope. Server edits would apply straight to models, with no review for files that are not open. |

The custom bridge is about 3,700 lines of TypeScript in `src/lsp` plus the Settings page, and 1,200 lines of Rust. It has 140 unit tests and 12 Rust tests (below).

### Architecture

- **Native, `src-tauri/src/lsp.rs`.** It decides whether a server may run, and moves framed messages. Its 11 commands are listed in `design/preflight/native-commands.tsv`.
- **Registry, `src/lsp/servers.json` and `registry.ts`.** These hold 24 adapters for the 26 requested languages. Each adapter has its launch candidates, manual install line, licence and notes. The native side compiles the same file in as its executable allow-list, so the two cannot drift apart. Settings can switch an adapter off, point it at another executable, or add a custom server.
- **Manager, `manager.ts`.**
  - **Scope:** one client per server and trusted folder, started lazily on the first matching file. The most specific trusted folder wins, so a nested worktree gets its own server.
  - **Concurrency:** concurrent opens share one start.
  - **Stopping and crashes:** the server stops after the idle time (10 minutes by default). After a crash it restarts with a 1 s, then 2 s backoff, then gives up and says so. A deliberate stop never restarts.
- **Client, `client.ts` and `rpc.ts`.**
  - **Protocol:** JSON-RPC 2.0 with checked message shapes, a bounded and batched outbound queue, cancellation and time limits.
  - **Negotiation:** capabilities are negotiated, and positions are UTF-16 only; a server that insists on anything else is refused.
  - **Requests from the server:** `workspace/configuration` is answered per adapter. `$/progress` is shown in the status bar.
- **Bridge, `bridge.ts`, `convert.ts` and `aliases.ts`.**
  - **Providers:** Monaco providers are registered once per language and answer only for models bound to a running server.
  - **Diagnostics:** both pushed and pulled (LSP 3.17 `textDocument/diagnostic`), with result ids, `unchanged` answers, inter-file refresh and retry on `ServerCancelled`.
  - **Worker languages:** a TypeScript, JSON, CSS or HTML file moves to an alias language while it is bound, so Monaco's worker and the server never both answer.
- **Edits, `edits.ts`, `changeset.ts` and `ChangesetReview.tsx`.** Every server edit is validated against the trusted folder.
  - **Applied directly:** an edit the person asked for in the open document, such as a rename, a code action or formatting. A rename that stays in the open document while the server places the declaration in another file of the folder is reviewed instead, with a note: that is what an out-of-date index produces (see the native check below).
  - **Reviewed first:** anything wider, such as other files, files that are not open, file creation, renames or deletion.
  - **Writing:** approved changes are written natively, all or nothing, with Undo.
- **Surfaces.** A status bar segment shows each server's state, with Start, Stop, Restart and Trust folder. It also shows the latest error or warning the server addressed to the person, or an error it logged, such as a failed project import. That message appears in its tooltip and menu until dismissed; there are no toasts. *Settings › Language servers* lists every adapter with its verification level, what was found on PATH, trusted folders, approved executables and running servers.

### Security model

- **Workspace trust is native.**
  - A server's folder must be inside a folder trusted through a native confirmation that the webview cannot answer.
  - Trust is stored by canonical path. A symlinked alias and its target are the same folder, and a folder reached through a link is checked at its real location.
  - `/` and the home folder can never be trusted whole.
  - Trust can be revoked from Settings. At most 256 folders can be trusted and 64 executables approved.
  - The trust file is `language-server-trust.json` in Glyph's app data.
- **Executable authorization is native.**
  - A built-in server starts without a prompt only as its bare manifest name, found on PATH, with the manifest's exact arguments.
  - Anything else needs a one-time native approval of that exact path and argument list: a configured path, changed arguments or a custom server.
  - Shells and command wrappers are refused outright, checked on both the name and the resolved file, so a symlink to a shell is refused too. The wrappers are `env`, `sudo`, `xargs`, `osascript`, `nohup` and the like.
- **Nothing runs in an untrusted folder.** Detection resolves executables with the login-shell PATH of the home folder. Shell setup therefore never runs inside an untrusted project, and nothing starts there.
- **Environment.** Servers get the same credential-free allow-list as other Glyph child processes. PATH comes from the login shell in the trusted folder, where the project may legitimately add tools.
- **Lifetime.**
  - Each server leads its own process group, and stopping it signals the whole group, so tsserver or rust-analyzer's proc-macro server cannot outlive it. The server gets stdin EOF, then SIGTERM, then SIGKILL after 1.5 s.
  - Reloading a window ends only that window's servers, and quitting Glyph ends all of them. Only the main window can start servers.
  - At most 16 servers run at once.
- **What a server sees.** It sees only local file tabs inside its trusted folder. Remote workspaces, notes, diff views, previews and AI scratch models never reach it. Diagnostics and locations outside the folder are dropped.
- **Paths are checked, not just compared.** The native side canonicalizes every root and executable. The webview translates between the editor's spelling and the canonical one. Every edit target is re-checked natively against the trusted folder when the edit is written (`apply_changeset_scoped`).
- **Edits.**
  - **Before anything is written:** edits are refused if their ranges overlap or are invalid, or if they target a document version that has since changed. Edits outside the folder are refused, and so are resource operations outside the folder.
  - **Reviewed changes:** they are prepared against the exact text that will be replaced. That text is the open model, the saved file or a draft. Review stops if a target changes before the person applies it.
  - **Writing and undo:** writing is atomic across files, with rollback. Undo checks that nothing changed in between.
  - **Requests from the server:** a `workspace/applyEdit` that arrives outside a command the person ran always goes to review.
- **Commands.** A command attached to a completion or a code action runs only if the server declared it in `executeCommandProvider`. Of Monaco's own commands, a server may trigger only suggestions and parameter hints.
- **Bounds.** A message can be up to 16 MiB. At most 64 MiB can be queued and 256 messages batched. Glyph keeps the last 64 stderr lines for error messages. One edit can touch at most 500 files and make at most 20,000 changes, and review reads at most 2 MB per file.

### Capability coverage

| Supported | Not supported yet |
|---|---|
| Diagnostics (push and pull), hover, completion with resolve and trigger characters, signature help, definition, type definition, implementation, references, document highlight, document symbols, folding, code actions with resolve, formatting, range formatting, prepare rename and rename. | Inlay hints, semantic tokens, call and type hierarchy, workspace symbols, code lens display, document links, colors, selection ranges, on-type formatting, linked editing, notebooks. Workspace-wide edits always go through review. |

### Real-server verification

Every row below ran against the real, unmodified server on 2026-12-23. The harness is `src/lsp/integration/servers.integration.test.ts`.

**What it drives.** The real manager, client, bridge, edit validation and changeset review, through `nodeNative.ts`. That file is a Node stand-in for the native bridge, with the same process groups and framing as `lsp.rs`. Trust and executable authorization are tested in Rust instead.

**The fixture.** Each server gets a fresh two-file project at its canonical path. A `Counter` type, a constructor and `increment(counter, by)` are declared in one file and called wrongly from the other.

**Required features.** These must pass:
- start;
- the expected type error;
- hover, completion and signature help;
- definition into the other file, and references across both files;
- document symbols;
- rename, reviewed and written to disk;
- an incremental edit that clears the error;
- shutdown, with the process group gone.

Code actions and formatting are recorded too.

| Server | Version | Required features | Notes |
|---|---|---|---|
| TypeScript, through `typescript-language-server` | 6.1.0, with the project's TypeScript 6.0.3 | All 11 pass, plus code actions and formatting. | Diagnostics are pushed, the first after 3.0 s. The rename changed both files. The server asks `workspace/configuration` for `formattingOptions`, and Glyph answers null. |
| TypeScript 7, through `tsc --lsp --stdio` | 7.1.2 | All 11 pass, plus code actions and formatting. | Diagnostics are pull only, the first after 0.1 s. It asks for `js/ts`, `typescript`, `javascript` and `editor`. |
| Python, through `pyright-langserver` | Pyright 1.1.414 | All 11 pass. Pyright has no formatter. | Diagnostics after 1.4 s. |
| Go, through `gopls` | v0.23.0, with Go 1.26.3 | All 11 pass, plus code actions and formatting. | Diagnostics after 0.8 s. gopls v0.25 needs Go 1.27. Its `serverInfo.version` is its whole build manifest, and Glyph shows only the version. |
| Rust, through `rust-analyzer` | 0.3.3162 | All 11 pass, plus code actions and formatting through rustfmt. | The type error comes from `cargo check` on save, after 14.8 s cold. |
| C, through `clangd` | Apple clangd 21.0.0 | All 11 pass, plus code actions and formatting. | Diagnostics after 0.1 s. The rename changed three files, one of them not open and read from disk. That needs the fixture's `compile_commands.json`. |
| Kotlin, through the JetBrains Kotlin LSP, Maven project with `mvn` on PATH | 271.4960.0 (Alpha) | All 11 pass, plus code actions and formatting. | Diagnostics are pull only, the first after 77 s of import and indexing. Completion took 9 s. |
| Kotlin, same server, no build file | 271.4960.0 | Start, symbols, sync and shutdown pass, plus code actions and formatting. Diagnostics, hover, completion, signature help, definition, references and rename get no answer. | The same happens in a Maven project without `mvn` on PATH. The server then logs "Failed to install the Maven import plugin", which the status bar now shows. |

**Unverified adapters.** The other 18 have not been run against their servers: Java, C#, Swift, PHP, Ruby, Lua, Bash, HTML, CSS, JSON, YAML, Terraform, Dockerfile, SQL, Vue, Svelte, Dart and Zig. They are configured from each server's documentation, and Settings marks them "Not yet verified". Only Kotlin's JetBrains candidate was run; fwcd's `kotlin-language-server` was not.

**Isolation, and what went wrong first.** Servers were installed into a scratch folder only:
- npm packages with `--ignore-scripts`;
- the Kotlin standalone zip, checked against its published SHA-256;
- Maven 3.9.16, checked against its published SHA-512.

The harness gives each run its own HOME, temp folder and XDG folders. The JetBrains server ignores HOME and TMPDIR, because Java takes them from the account and the system. The Maven it starts also ignores JVM options set in the environment. The first runs therefore wrote into the real profile:
- `~/Library/Caches/JetBrains/IntelliJServer`;
- `~/Library/Application Support/JetBrains/IntelliJServer`;
- `idea-system…` folders in the system temp folder;
- Maven downloads in `~/.m2`.

Creation times confirmed that each of these came from these runs, and all were removed. The existing contents of `~/.m2` were left as they were. The harness now passes `user.home` and `java.io.tmpdir` through `IJ_JAVA_OPTIONS` and `JAVA_TOOL_OPTIONS`, and the Maven fixture through `.mvn/jvm.config`. The last runs left `~/Library`, the home folder, the temp folder and `~/.m2` unchanged.

**Rerunning.** Set `GLYPH_LSP_SERVERS=<config.json>` and run `vitest run src/lsp/integration`. The file header documents the config format. Without that variable, the harness is skipped.

### Native verification (sandbox)

Glyph Dev ran in the sandbox profile on 2026-12-23: a synthetic home folder and the fixture workspace. It was driven through the accessibility tree, with captures by window id (`design/phase06b/tools/sb.sh`). The project was a three-file C program in `relay/native`: `counter.h`, `counter.c` and `main.c`, plus a `compile_commands.json`. The server was the system's clangd, Apple clangd 21.0.0 from the Command Line Tools. Captures are in `design/review/phase10a/`.

| Step | Result | Capture |
|---|---|---|
| Open `main.c` in an untrusted folder | Monaco's C highlighting, no server process, and a status bar offer: "Trust folder for C, C++ and Objective-C…". | 33 |
| Trust the folder | The native dialog names the folder and says what trusting it allows. Trust Folder started clangd as the leader of its own process group. | 34 |
| Diagnostics | The status bar showed "1 error". F8 showed clangd's "Too few arguments to function call, expected 2, have 1", with the related location in `counter.h`. Document highlights worked. | 35 |
| Rename across files | F2 on `make_counter` opened the review: three files, one open and two read from disk, +3 −3 lines. Apply wrote all three. The toast's Undo put all three back ("Change undone · 3 files restored"). | 37, 38 |
| Rename again, straight after | clangd answered with `main.c` only. Its index of `counter.c` and `counter.h` still held the text from before the write, because it does not reindex on `workspace/didChangeWatchedFiles`. Before the fix, Monaco applied that edit in the buffer, and the build broke (3 errors). Now the bridge asks the server where the symbol is declared. When that is another file in the folder, the edit is reviewed, with a note that says so. | 39 |
| Restart from the status menu | The old clangd exited, and a new one started as its own group leader. The next rename covered all three files again. | — |
| Settings › Language servers | The running row shows the version, open documents, uptime, memory and CPU. The verification badges are shown in four appearances. | 36 |
| Quit | ⌘Q ended clangd, checked twice. | — |

**Defects found and fixed here:**
- **Settings callout:** it lacked a space after its bold first sentence.
- **Running row:** "0% CPU" wrapped onto a second line, and Restart and Stop stacked. After that fix, clangd's long version string pushed the rest of the line out of view. Facts now break only after a separator, and the line is not clamped.
- **Amber in Light:** the Experimental badge and warning text used the dark themes' amber, which was faint on the light background. Light now uses a darker amber.
- **Kotlin note:** the two-line limit on help text cut it off; it is shorter now.
- **One-file rename:** a stale index's rename was applied to one file; it is now reviewed, as above.
- **Evidence driver (`sb.sh`):** its focus guard recorded "missing value" as the operator's app, so every later hand-back failed silently. It now records bundle ids only.

**Not checked in the app:**
- The status bar notice for a server's error or warning. It is unit-tested, and the Kotlin harness run logged the import error that would raise it.
- Tooltips on pointer hover. Synthetic pointer events do not reach the webview.
- Servers other than clangd. They ran only through the real-server harness above.

### Unit tests

All 140 tests in `src/lsp` drive the real client, manager, bridge and changeset code. They use a fake native bridge (`fakeServer.ts`) and a fake Monaco (`fakeMonaco.ts`).

| File | Tests | What they cover |
|---|---|---|
| `bridge.test.ts` | 27 | Attach gating, alias languages, sync, diagnostics (push, pull and stale versions), providers, the command allow-list, edit routing (including a rename that skips the declaration's file), refused edits, and previews. |
| `edits.test.ts` | 26 | Workspace edits inside the folder, duplicate documents, size limits, line endings, clamped and surrogate positions, overlaps, and insert order. |
| `client.test.ts` | 22 | Initialization, refused position encodings, malformed answers, cancel, crash and exit during start, the stop sequence (including a hung stop), sync kinds, configuration, progress, and server messages. |
| `convert.test.ts` | 17 | Enum tables, positions, untrusted markdown, diagnostics, completion edits, locations, symbols, signatures and folding. |
| `manager.test.ts` | 17 | Eligibility, missing executables, shared starts, nested worktrees, canonical paths, diagnostics outside the folder, stop during start, idle stop and crash backoff. |
| `changeset.test.ts` | 12 | Review targets (disk, saved, draft), EOL handling, refusals, one review at a time, apply, undo and line shifts. |
| `rpc.test.ts` | 10 | Ordering and batching, correlation, errors, time limits, cancellation, back-pressure, malformed input and closing. |
| `registry.test.ts` | 9 | The 26 languages, safe names and arguments, extension mapping, verification gating, lookup order and settings validation. |

The 12 Rust tests are 10 in `lsp.rs` and 2 in `fs.rs`. They cover framing and runaway headers, the environment allow-list, trust and its symlink keys, the store format, and the manifest. They also cover exact built-in authorization, approvals, shells behind any name, and ending a whole process group. The changeset tests check that writes are all-or-nothing, that symlink escapes are refused, and that permissions are kept.

A mutation check reverted four of the fixes one at a time; the tests caught each one.

### Limitations

- **No remote language servers.** Remote workspaces keep Monaco's support and the declaration index.
- **TypeScript has two paths.**
  - `typescript-language-server` runs the project's own tsserver, plugins included, and needs TypeScript 6 or older in the project.
  - TypeScript 7 has no tsserver and serves LSP itself, through `tsc --lsp --stdio`. Both are launch candidates, in that order.
- **Rust.** The rustup proxy `rust-analyzer` fails unless the component is installed (`rustup component add rust-analyzer`). Glyph explains this when the proxy exits.
- **Kotlin.**
  - JetBrains' server is Alpha and partly closed source.
  - Semantic features need a Gradle or Maven project. Importing one runs that build up to `generate-sources`, which executes its plugins and downloads its dependencies.
  - A Maven project also needs `mvn` on PATH.
  - The server's import status arrives through its own `intellij/*` notifications. Glyph does not read those; it shows the logged error instead.
- **clangd** needs a `compile_commands.json` for references and renames that span files. Its index (`.cache/clangd/index`) is written inside the project, so it shows as untracked changes in Source Control unless the project ignores `.cache`. It does not reindex files changed on disk until they are opened or it restarts. Straight after a reviewed rename, a second rename can therefore return only the open file. Glyph reviews that edit with a note instead of applying it, and Restart refreshes the index.
- **Servers keep their own caches** in the person's profile, and Glyph does not redirect them:
  - gopls in `~/Library/Caches/gopls`;
  - JetBrains in `~/Library/Caches/JetBrains/IntelliJServer` and `~/Library/Application Support/JetBrains/IntelliJServer`;
  - Maven in `~/.m2`;
  - rust-analyzer and clangd inside the project (`target/`, `.cache/clangd`).
  - After stopping, the JetBrains server and rust-analyzer can leave folders in the temp folder: `idea-system…` for JetBrains, `proc-macro-srv…` for rust-analyzer.
- **Configuration.** `workspace/configuration` is answered only for sections Glyph knows. Anything else, such as typescript-language-server's `formattingOptions`, gets `null`, so servers use their defaults. The person's settings for a server are not yet editable in Glyph.
- **Approvals.** An executable approval names a path and arguments, not a file hash. Replacing the file at an approved path keeps the approval, as it does in other editors.
- **Review size.** Review refuses files over 2 MB, and edits over 500 files or 20,000 changes.

## 18. AI edits applied as one change

Before this, *apply all* in an AI chat wrote the proposed edits one file at a time. If the third of five failed, because the file had changed or an edit no longer matched, the first two stayed written and the rest stayed queued. The task was then half done, and the person had to work out which half.

**Now.** Several local edits from one chat go in as one change (`applyPendingEditSet` in `src/ai/pendingEdits.ts`):
- Each file's new text is computed from its current text and every edit proposed for it, in order, with the same rules as a single edit: one unique match, and a whole-file overwrite only over the text it replaced.
- The native changeset from §17 (`apply_changeset_scoped`) then writes every file or none. It refuses if any file changed after Glyph read it. If a later file fails, it puts back what it already wrote.
- The chat's edit permission and workspace are checked before the files are read, and again just before the write.
- One Undo restores the whole set, again all or nothing. It refuses if any file has changed since Glyph wrote it.
- Task Mode links each applied file to every proposal that produced it, so several edits to one file are not reported as discarded.

A lone edit, and edits for an SSH workspace, keep the one-at-a-time path. Per-file Undo stays available for each file in the set.

**Native changeset.** It can now create and remove files as well as replace them:
- `expected: null` creates a file. The file must not exist, not even as a dangling link, and its folder must already exist inside the root. The name is reserved before the staged text moves in, so nothing is ever replaced.
- `contents: null` removes a regular file that still holds the reviewed text. Undo of a created file uses this. The file is set aside first and deleted only after every other step has succeeded.
- A failed step undoes the earlier ones: replaced text goes back, created files are removed, and removed files return.

Folders for new files are created just before the write, as the one-at-a-time path did. If the write is then refused, those empty folders stay.

**Tests:**
- `fs.rs`: two new tests. One covers create, replace and remove together; refusing an existing file, a missing folder, a path outside the root, an empty change and a link; and Undo. The other makes a later step fail and checks that the earlier ones are put back.
- `pendingEdits.test.ts`: five new tests. They cover one native call for four edits across three files, a stale edit, a create over an existing file, a file saved between the read and the write, Undo after a hand edit, and mixed chats or remote edits.
- `PendingEditsReview.test.tsx`: two new tests. A chat's local edits go in as one set and remote edits stay single; a refused set leaves every edit queued.

## 19. Task Mode plan

The task card showed Glyph's evidence stages: Context, Work, Changes and Checks. It did not show the steps the AI intended, so nobody could see what it meant to do next or how far it thought it had got.

**Now:**
- **Asking for a plan.** The Task Mode system context asks the AI to keep a short plan under a line that reads "Plan:". It is a Markdown checklist of at most 8 steps. The AI repeats it with updated marks whenever a step is done or the plan changes, and may tick a step only when Glyph returned evidence for it.
- **Reading it.** After each reply in a task, Glyph reads the last checklist under a plan heading (`extractTaskPlan` in `src/ai/taskMode.ts`). The headings it accepts are "Plan:", "## Plan", "**Plan**", "Updated plan" and "Revised plan". Only checklist items count, so an ordinary list in an answer is never taken for a plan.
- **Showing it.** The task card shows the plan above the stages, with "N of M done" (`TaskModePlan.tsx`). Its tooltip says that a tick is what the AI reports, while the stages are Glyph's evidence. The progress bar still counts evidence only.
- **Keeping it.** The plan is saved with the task and comes back after a restart. A restored plan has the same bounds as a new one: at most 12 steps of 160 characters.
- **Fitting it.** The plan list is at most 108 px tall, about five and a half steps, so a long plan cannot push the conversation out of a short window. When a new plan arrives, the list scrolls so that the first step still to do is in view, with the step before it for context. A list that scrolls can be reached with Tab.
- **In the reply.** Checklist items in any AI reply (`- [ ]`, `- [x]`, and numbered `1. [x]`) are drawn with the same circle and tick as the plan, not as literal brackets (`MarkdownText`). Its styles load with the component, so the chat window draws them too. A tick has the hidden text "(done)" for screen readers.

**Tests:**
- `taskMode.test.ts`: four new tests. They cover each heading style; the last plan in a reply wins; ordinary lists, sentences that mention a plan, and empty checklists are ignored; the bounds and restore; and the request in the system context.
- `TaskModePlan.test.tsx`: two tests. One renders the steps and their done state, and nothing without a plan. The other gives the list a layout and checks that it scrolls to the first step still to do, back to the top for a fresh plan, and is focusable only while it scrolls.
- `MarkdownText.test.tsx`: checked, unchecked and numbered checklist items get marks. A plain bullet, `[link]` text and `[]` stay ordinary list items.

**Fixture.** The sandbox AI fixture (`design/phase07/tools/fixture-ai.mjs`) answers a Task Mode request with a reply that keeps a plan, so the card can be checked without a model. A later turn of the same task gets an updated plan of seven steps with three done, so the update and the scrolling can be checked too.

### Native verification (sandbox)

The sandbox's local provider pointed at the fixture on 127.0.0.1:1235, through Glyph's real streaming client: 7 tools offered and the Task Mode context sent. The Base URL was put back to 1234 afterwards.

| Step | Result | Evidence |
|---|---|---|
| New chat, Task on, "Fix the failing router test", Start | The card shows "Plan 1 of 4 done": the first step ticked and dimmed, three circles, then the stages | `40-task-plan-in-card.png` |
| Quit and relaunch | The task comes back paused with the same plan | |
| Resume, then a follow-up | "Plan 3 of 7 done". The list scrolls, so the four steps still to do are all in view, with a thin scrollbar; Work shows 2 responses | `44-task-plan-updated-scrolled.png` |
| Hide the card and read the reply | The checklist in the reply has ticks and circles, not `[x]` and `[ ]` | `45-reply-checklist-marks.png` |

**Defects found and fixed here:**
- In a 790-pixel window, the first plan already left room for only a line of the conversation, and a plan of eight steps would have pushed it out. The list now has a bounded height and scrolls (see *Fitting it*).
- The reply showed the plan as bullets with literal `[x]` and `[ ]`, although Glyph had asked for that format. Replies now draw checklist items (see *In the reply*).

## 20. Command block actions

§5 deferred block actions because a decoration beside the output has no keyboard path. The command picker (Commands ⌄ above the terminal's scroll rail) already lists every retained command, with its exit code and End, so the actions go on its rows.

**Now:**
- **Copy.** Every finished command whose end is still retained has Copy. It copies `$ command` and the output, and the toast says whether all of it was copied.
- **Ask.** A failed command also has Ask. It opens Ask Glyph with the command and its output attached and the same drafted question as the failure notification's Investigate (`investigateCommand.ts`, now shared by both). Nothing is sent until the person reviews and sends it. The usual check for possible secrets in attached context still applies when it is sent.
- **What is taken** (`TerminalScrollNavigation.commandOutput`):
  - The rows between the command's start and end markers. The command line itself is not repeated, because the start marker is the first output row (OSC 133 C).
  - Wrapped rows are joined back into their lines.
  - At most 2,000 rows and 64 KiB; past either, the output is shortened and the toast or attachment says so.
  - The command is its redacted label, so a command that looked like it held a credential appears as "[sensitive command]".
  - When scrollback has dropped the output, Copy and Ask say "That output is no longer retained" and do nothing.
- **Detached chat.** Before this, Investigate and Ask only brought a detached Ask Glyph window forward: the command, its output and the drafted question were silently left behind. The composer that owns the detached chat now attaches them and sets the draft, which the window shows, and then brings it forward.

**Tests:**
- `scrollNavigation.test.ts`: four new tests in a real xterm buffer.
  - A finished command's output: a printed space at a wrap survives and blank rows at the end are dropped. A sensitive command keeps its redacted label.
  - A wide character that wraps past the last column does not gain a space.
  - Nothing for a running, unknown, expired or disposed command.
  - The 2,000-row and 64 KiB bounds.
- `TerminalNavigation.test.tsx`: two new tests.
  - Copy and Ask appear only where they apply. Copy writes the text and reports a shortened copy or a refused clipboard. Ask hands the run to Ask Glyph and closes the picker.
  - Output that has left scrollback is neither copied nor sent.
- `TerminalAiComposer.interactions.test.ts`: with a detached chat, the owning composer attaches the parked command and draft before bringing the window forward.

### Native verification (sandbox)

In the sandbox terminal, `seq 1 60`, then a `printf` that prints three lines of a test failure and exits 1:

| Step | Result | Evidence |
|---|---|---|
| Commands ⌄ | The failed row has End, Copy and Ask; the successful row has End and Copy | `41-command-picker-copy-ask.png` |
| Ask on the failed row | The docked Ask Glyph opens with "run · printf 'FAIL src/rout… · exit 1" attached and the drafted question. Nothing is sent | `42-picker-ask-docked.png` |
| Detach Ask Glyph, clear its draft, then Ask again | The chat window shows the drafted question, and its context list gains the run: Context goes from 2 to 3 | `43-picker-ask-detached-window.png` |

Copy was not pressed natively, because it would have replaced the operator's own clipboard. It is covered by the unit tests.

**Defects found and fixed here:**
- With a detached chat, the attachment and the draft were dropped (see *Detached chat*). This was there before §20: the failure notification's Investigate had the same fault.
- With three actions, a failed command's label shrank to "printf 'FA…". The picker is now 400 px wide instead of 350.
- The picker's footnote still said "Jump only" and its accessible name was "Jump to command output". They now read "Nothing runs from this list" and "Command output".

**Not done:** Quick Look of a block's output, and actions on the decoration itself (§5).
