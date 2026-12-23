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
