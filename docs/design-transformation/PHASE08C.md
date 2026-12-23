# Phase 08C · application-wide experience refinement · in progress

Authorised by the continuous development authorization (2026-12-23). Scope: every surface outside the Phase 07–08B work, brought to the CORE language without removing capability, duplicating systems or advertising anything that does not exist. Terminal DNA (typography, spacing, block cursor) is preserved.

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
| Git / Source Control | Not started | | |
| SSH and SFTP | Type floor done | | 7418fdb (SftpView had 24 sub-11 px sizes). Not reviewed natively: needs an SSH fixture |
| Kubernetes, Docker, Tailscale | Not started | | |
| Notes / Vault | Not started | | |
| Saved Fixes, Jobs, Workflows, Timeline | Type floor done | | 7418fdb (workflow CSS 18 sizes). Visual review pending |
| Beautiful Logs | Not started | | Evolve the existing viewer; no duplicate |
| Clipboard History | Done | `phase08c/07` | 0c57c8c: theme tokens (meta/footer were #444/#333 on fixed black), UI face, muted CORE label; clip text stays monospace |
| Command Center (palette) | Not started | | Highlight issue recorded in 08B |
| Context menus and dialogs | Not started | | |
| About Glyph | Done | `phase08c/08`, `09` | 1881e5a and follow-up: approved lockup, brief headline, six shipped principles, real shortcuts only (no ⌘, binding exists), privacy and guide disclosures, real version, existing updater. **Limit:** no third-party acknowledgements file exists, so the page links the MIT LICENSE only; generating notices is a Phase 09 licensing item |
| First-launch onboarding (WelcomeDialog) | Not started | | |
| Terminal personalization | Not started | | |
| Home / startup | Not started | | |

| Command Center | Highlight fixed | `phase08c/10-palette-readme-before`, `-after` | File results arrive after cmdk auto-selects the first row, so the highlight stayed on a wallpaper. It now follows the top result until the person moves it with keys or the pointer. **Open:** weak fuzzy matches (wallpapers for "README") still list; ranking is unchanged |
| First-launch onboarding | Done (returning view verified) | `phase08c/11-welcome-before`, `-after` | UI face, opaque popover, mark plus name instead of the green "GLYPH / WELCOME" kicker, 12–14 px text, path in mono. First-run variant shares the CSS; not captured because it needs a fresh prefs profile |
