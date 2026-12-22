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
