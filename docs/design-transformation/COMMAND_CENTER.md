# Universal Command Center and Keyboard Experience

Status: requirements recorded during Phase 08A (22 December 2026). This is a dedicated keyboard-first milestone spread over 08C, 09, 10A and 12. Nothing here is implemented beyond the "Current state" table and the two Phase 08A fixes listed below.

## Current state (to audit in Phase 09; extend, do not replace)

| Area | Existing implementation |
| --- | --- |
| ⌘K palette | `src/command-palette/`: `CommandPalette.tsx`; `query.ts` (colon scopes such as `f:`, `g:`, `w:`, `k8s:`); `sources.ts`; `useLauncherItems.ts`; `history.ts` (recent commands); `terminalActions.ts`; `fileTargets.ts`. It has a confirmation step for consequential commands and an action menu (⌘.). |
| Terminal history | `src/TerminalHistory.tsx` and `src/terminal/historySearch.ts` (recency-first; exact, prefix, substring, term and fuzzy fallback; Ctrl+R-style abbreviations), plus saved-command capture. Retention and privacy settings are in `TerminalHistorySettings`. |
| Command lifecycle | OSC 133 and OSC 7 from the bundled shell integration (`src-tauri/src/scripts/`), consumed by `shellCommandMarkers.ts`, `promptTracker.ts`, `commandOutputCapture.ts` and `failureStore.ts`. See [TERMINAL_PERSONALIZATION](TERMINAL_PERSONALIZATION.md). |
| Shortcuts | `src/shortcuts/ShortcutsDialog.tsx`, a capture-phase window handler in `App.tsx`, Settings ⌘F, and editor and terminal key handling. |
| Settings search | `src/settings/settingsSearch.ts` (Phase 08A ranks name matches above keyword-only matches). |

## Phase 08A fixes found during native verification

These are recorded here because they are keyboard-continuity defects of exactly this kind.

- Focus restored into a hidden workspace layer is moved to the active layer (`WorkspacePanels`, `data-workspace-layer`). Before this fix, keystrokes could reach an invisible terminal or editor after a dialog closed.
- Running "Open settings" while Settings is already the active tab moves focus into Settings (`focusSettings`). ⌘F still works when focus has fallen to `<body>`.
- Apply and Cancel in the Studio move focus to the Studio heading rather than letting it drop when the buttons disable themselves.
- The top settings search result shown is always the one Return opens.

## ⌘K command center

- Audit before changing the architecture. Preserve every existing command, source and integration.
- Discovery covers app actions, files, settings, terminal commands, git, AI actions, remote connections, workflows and infrastructure tools.
- Evaluate:
  - prefixes (`query.ts` scopes already exist);
  - fuzzy matching;
  - recent and frequent actions;
  - workspace-specific ranking;
  - contextual suggestions from real application state only.
- Relevance: wallpapers and unrelated settings must not outrank relevant commands.
- Navigation, information retrieval and consequential execution must look and behave differently. Keep the existing confirmation and approval paths.

## Enhanced history (Ctrl+R)

- Audit the shell's reverse search, `TerminalHistory`, lifecycle tracking and session history. Extend them; do not add a second history store.
- Search covers:
  - fuzzy matching;
  - filters by workspace, session and failed commands;
  - status, cwd and timestamps when they were observed;
  - saved commands;
  - output references when they exist.
- Never fabricate metadata.
- Selecting a command inserts it for review and never runs it by default.
- Sensitive-command exclusions and privacy settings apply.
- Compatible with native reverse search, Oh My Zsh, Powerlevel10k and fzf. Users choose Glyph-enhanced or native behaviour.

## Native terminal intelligence (recorded 22 December 2026, during 08B)

Three connected capabilities extend the existing engine. None of them is a new engine.

### Existing engine (audited during 08B)

The native engine is preserved, together with its safeguards:
- `src/terminal/useAutocomplete.ts` and `AutocompleteBar.tsx`: a prefix-match dropdown over 500 unique shell-history entries.
- The engine reads input from the prompt column (OSC 133) to the cursor and retries once for PTY echo.
- Keyboard behaviour (`Terminal.tsx`):
  - Tab inserts the selected suggestion.
  - Enter runs exactly what was typed.
  - ↑/↓ move through the dropdown only while it is open; otherwise they recall shell history, and the dropdown is suppressed for 300 ms.
  - Esc dismisses.
- zsh-autosuggestions is suppressed in Glyph sessions (`zshrc.zsh`, 3104f81) because of a documented phantom-paste bug (the previous command recalled into the prompt on focus or resize). The suppression also prevents duplicate suggestions. It is scoped to the session and never edits dotfiles. Regression tests are in `zshAutosuggestSuppression.test.ts`.
- 08B added Settings → Terminal → Suggestions, Glyph or Off. A shell-native mode is **not** offered. It may be considered only after the phantom-paste bug is resolved and regression-tested.

Known limits to refine:
- History loads once per terminal mount, so there is no refresh.
- Prefix match only; no recency or frequency ranking.
- No workspace context.
- Fixed positioning, with no edge handling.
- Single line only.
- No ghost text or partial acceptance.
- The dropdown is not yet in the CORE style.

### Unified suggestion architecture (binding)

- **One authoritative system.** A single suggestion state, ranking mechanism, presentation controller and acceptance handler, extended from `useAutocomplete`. Command Composer, native shell completions, saved commands, workspace context and optional AI are **providers** feeding it. No second dropdown, engine or terminal key handler.
- **Responsiveness.**
  - Local history results appear immediately.
  - Asynchronous providers, such as completions and AI, merge in later.
  - Stale requests are cancelled when the input, pane, focus or shell context changes.
- **Input safety.**
  - The terminal input path and the phantom-paste safeguards are preserved.
  - Tab, Enter, the arrows and Escape keep their current meaning.
  - Input is never intercepted from running commands, interactive TUIs or unsupported shell contexts.
- **Configuration.** Each provider is optional and independently configurable.
- **Regression tests required.** Conflicts between autocomplete, Composer, native completion, Ctrl+R, cursor movement, resize and focus changes.

### Local-first and privacy-first (binding)

- **Works without AI.** Command Composer, autocomplete, Glyph Prompt and Recall work fully without AI providers, a network connection or API credentials. They rely on:
  - deterministic parsing and local command specifications;
  - local history and workspace metadata;
  - supported shell completion mechanisms.
- **AI is off by default.** AI command generation, semantic interpretation and advanced suggestions are optional. They reuse the Ask Glyph context review, provider configuration, permissions and approvals.
- **Nothing is sent automatically.** Keystrokes, command history, environment variables, credentials, workspace contents and remote infrastructure details never go to a provider without review.
- **Completions are audited.** Native shell completions are checked for command execution, side effects and network access. No arbitrary command is run just to produce a suggestion.
- **History protection.**
  - Sensitive-history exclusions, storage protection, retention controls and workspace isolation.
  - Secret detection is best effort, never a guarantee.
  - 08B applied the same principle to clipboard history: password-manager markers, pattern exclusion, Saved / This launch / Off modes, and a review with removal the user explicitly asks for.
- **Offline check.** The full core experience is validated with network access disabled (Phase 11).
- **Audit.** Astra (Phase 12) audits all of the above.

### Command Composer (optional provider)

Command Composer covers:
- syntax-aware input and recognition of commands and subcommands;
- contextual flags, argument completion and documentation;
- multi-line composition;
- inline validation only where it is reliable;
- environment-aware warnings;
- native completion integration;
- optional natural language to command.

Principles:
- Local, deterministic and offline first.
- It is driven by extensible command specifications, starting with git, docker, kubectl, ssh, npm, pnpm and cargo, rather than logic hard-coded into the UI.
- It preserves quoting, pipes, redirects, substitutions, aliases, functions and expansions.
- It never claims complete understanding of dynamic shell behaviour.
- It never executes a command automatically.

### Glyph Recall (Ctrl+R evolution)

Recall extends `TerminalHistory` and `historySearch` with:
- exact, fuzzy, recency and frequency ranking, workspace-aware and session-aware;
- success and failure filters;
- cwd and environment context, saved commands and related workflows;
- optional intent-based or semantic search, with local indexing first and no unnecessary model dependency.

A selected entry is inserted for review and never executed. Sensitive exclusions and privacy controls apply.

### Shared terminal intelligence

These systems are connected through the existing pieces, with no new store:
- shell integration (OSC 133 and OSC 7), prompt context and command lifecycle;
- autocomplete, Composer, history and Recall;
- session outline, Beautiful Logs, workflows and Ask Glyph. (Saved Fixes was removed in Phase 08C; legacy records are reachable as workflow drafts.)

Each item is labelled **observed** (shell events), **inferred** (parsing) or **AI-generated**. No command metadata is fabricated. Terminal content is never sent to a provider automatically.

### Design

- CORE style, instant response, refined dropdowns and fluid transitions.
- Keyboard first, with predictable focus, accessibility and reduced motion.
- Terminal DNA preserved: the blinking block cursor and spacious command presentation.
- Advanced controls appear in context and leave when they are no longer needed.
- No permanent dashboard.

### Phases

| Phase | Work |
| --- | --- |
| 09 | Audit the architecture, shell compatibility, command parsing, history, prompt integration, security and performance. |
| 10A | Command Composer, the enhanced engine and Recall. |
| 11 | Validate with real development and infrastructure workflows. |
| 12 | All three are in the Astra audit. |

Glyph Prompt is coordinated in [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md).

## Keyboard continuity

- Audit application, terminal, editor and AI shortcuts for conflicts and inconsistencies.
- Predictable focus restoration and context-aware handling.
- Preserve shell control sequences, editor shortcuts and user customizations.
- Never intercept terminal shortcuts globally without considering:
  - the foreground program;
  - remote sessions;
  - interactive TUIs such as vim, less and fzf.
- Shortcuts are discoverable and configurable.

## Interaction quality

- CORE design and refined typography.
- Instant response, fluid opening and dismissal, smooth selection and contextual previews.
- Preserves terminal input, editor state and conversation drafts.
- Respects reduced motion.
- Verified with continuous native recordings and frame-timing measurements, never interpolated or duplicated frames.

## Phase mapping

| Phase | Work |
| --- | --- |
| 08C | Refine the existing palette, keyboard consistency and visual quality. |
| 09 | Audit shortcut conflicts, shell compatibility, the history architecture, privacy and performance. |
| 10A | Advanced contextual search, developer actions and enhanced history. |
| 12 | The Astra audit covers command center quality, keyboard responsiveness and shell compatibility. |
