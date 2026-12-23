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
  - Moving the failure notification's actions onto the block: this needs a keyboard path into decorations.
  - Per-block copy and Quick Look.
  - Block height does not re-measure after a reflow on resize.
