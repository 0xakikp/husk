# Tab management and overflow · intermediate checkpoint accepted

Recorded in the [roadmap](ENGINEERING_ROADMAP.md) ("Tab management and overflow") from the operator's brief of 2026-12-23, with a second brief the same day on relaxed adaptive sizing. It is built after the remaining 10B items and before 10C, sizing first. Evidence: `design/review/tabs/`. Phase 12's Astra audit covers it.

**Status (2026-12-24):** the operator accepted the work as an intermediate checkpoint and added Close Others and Close to the Right (§7). Built: §2–§7. Grouping is deferred (§8). Tests, mutations and native verification: §9–§11.

## 1. Audit

The read-only audit of the tab strip, its model, the Command Center and terminal lifecycle is summarised in the roadmap item: what exists, what is partial or missing, and what is to be checked while building. Nothing is rebuilt that already works:
- One strip for terminals and files.
- Reveal of the active tab and wheel scrolling.
- Roving focus.
- Pinning, and drag reordering within each kind.
- Reopen Closed Terminal.
- Terminals that stay mounted when hidden.

## 2. Unsaved editor text is never lost by closing a tab or quitting

**Defect found by the audit, fixed at once.** Closing a file tab removed it from the open files. The editor then disposed its model and cleared its unsaved state, so unsaved edits were lost without a question. Quitting did not count unsaved files either. The notes dock already refused to close an unsaved note; file tabs had no such check.

**Now:**
- Closing a file tab with unsaved text asks *Save changes to name?*, with *Save* (focused, as in other editors), *Don't save* and *Cancel*. Esc and an outside click cancel.
  - Save writes exactly as ⌘S does: local or over SSH, marking it saved and notifying the language server. ⌘S now uses the same function (`src/editor/unsavedFiles.ts`).
  - A failed save keeps the tab open and says why.
  - A file deleted on disk while open says its text exists only in the editor.
- A file that could not be opened shows a placeholder and is marked "new". It asks only once something was typed into it, so Save never writes the placeholder to disk.
- The quit confirmation lists unsaved files, with their folder and name, beside running work. When they are the only reason to ask, it says *Quit Glyph without saving?* and *Keep working to save them first.*
- Monaco is loaded only when a file is marked unsaved. That means an editor already loaded it, so a plain quit never loads the editor.

**Tests:**
- `unsavedFiles.test.ts`: which states would lose text, including an untouched placeholder; Save locally and over SSH, as ⌘S does.
- `UnsavedCloseDialog.test.tsx`, mutation-checked:
  - A clean tab closes without asking.
  - Save is focused and writes before closing.
  - A failed save keeps the tab.
  - Don't save and Cancel.
  - A second request is cancelled.
  - Escape cancels.
- `quitGuard.test.tsx`:
  - Unsaved files are listed without loading the editor when none are marked.
  - The wording when only unsaved files would be lost.

**Native verification** (sandbox, `relay` fixture):

| Step | Result | Evidence |
|---|---|---|
| Type into README.md, close its tab | *Save changes to README.md?* with Save focused | `01-unsaved-close-dialog.png` |
| Cancel | The tab and the draft stay; the file on disk is unchanged | `02-cancel-keeps-draft.png` |
| ⌘Q | *Quit Glyph without saving?* lists README.md; Keep working leaves Glyph open | `03-quit-lists-unsaved-file.png` |
| Close again, Don't save | The tab closes; the file on disk is unchanged | — |
| Type into index.ts, close, Save | The draft is written and the tab closes. The fixture file was then restored from a backup | — |
| ⌘Q with nothing unsaved | Quits without a prompt | — |

The capture of the quit dialog predates one refinement: each row now shows folder and name, such as `relay/README.md`, instead of repeating "Unsaved file" under the *Unsaved files* heading.

**Found for the tab work:** every tab's close button was named "Close tab" for assistive technology, without the tab's name. Fixed in §3.

## 3. Relaxed adaptive sizing (second brief)

**Built** (`src/shell/TabBar.tsx`, `TabBar.css`, `GlyphCarbonShell.css`):
- **One shared width.** Tabs are 184 px while there is room. As more open they compress evenly, down to a readable minimum of 128 px, and only then does the strip scroll. They never stretch: one or two tabs stay 184 px.
  - **Why shared rather than sized to each title:** a terminal's title follows its working directory, and the active title is set in a heavier weight. With content-sized tabs, every `cd` in a terminal and every selection moved the tabs beside it.
  - **220 px evaluated:** at 1440 px with the sidebar open, four short-titled tabs already compress to about 201 px and read as mostly empty. At 184 px the same four fit at full width (evidence 07).
- **Pinned tabs are compact.** They fit their label up to 152 px and never compress. A hidden copy of the title in the active weight keeps a pinned tab's width when it is selected.
- **Padding and close buttons.** There are 14 px before the icon (was 12; CORE uses 14). The close button keeps its place at the end of every tab, whether shown or not.
- **Height.**
  - The bar stays 42 px (36 px compact). A tab is the bar's height less its 5 px top padding.
  - Compact density used to keep a fixed 37 px tab in its 36 px bar. That was read from the CSS, not observed. Compact tabs are now 31 px.
- **Split and Focus stay put, and so do the tabs.** While any terminal is open, the bar keeps room for the wider label of each pair (*Switch pane*, *Restore*). The layout actions exist only for an active terminal and change label when it splits or focuses. Reserving the room means that selecting a file, Settings or Ask Glyph, or splitting a terminal, never changes the width the tabs share.
- **No shift while closing with the pointer.** After a tab is closed with a pointer click, the remaining tabs keep their width until the pointer leaves the bar or a tab opens. The next tab's close button therefore arrives under the pointer. Key presses and accessibility presses close without holding.
- **Tooltips.** A terminal's title is offered on hover only when the tab cuts it off; it is measured on hover rather than observed per tab. A file's path, which the tab never shows, is offered always.
- **Accessibility and renaming.**
  - Each close button names its tab, for example *Close index.ts*.
  - The rename field follows the same width rules as the tab it replaces.

**Tests** (`TabBar.test.ts`, 4 new and 4 updated):
- A cut-off title only on hover, dropped once it fits again; a file's path always.
- The width hold:
  - Only after a pointer click.
  - Released when the pointer leaves or a tab opens.
  - Sets both the width and the minimum.
- The reserve holds both labels of each pair while a file is active, and is absent with no terminal open.
- The CSS rules for the shared width, the minimum, pinned tabs, the active-weight copy and the tab height.

18 mutations were each caught:
- the title always offered, or never removed;
- the path tooltip dropped;
- a keyboard close holding widths, or no hold at all;
- the hold never released, kept when a tab opens, or setting the width only;
- the reserve with only the current labels, missing while a file is active, or present without terminals;
- a generic close name;
- the rename field losing pinned sizing;
- tabs that never shrink, no minimum, or pinned tabs sharing the width;
- the bold copy on every tab;
- compact tabs taller than the bar.

**Native verification** (sandbox, `relay` fixture, Carbon, 1440 × 900 unless stated). Widths come from accessibility frames: a tab's pitch less the 2 px gap.

| Check | Result | Evidence |
|---|---|---|
| Four tabs, before and after | Tabs sized to their titles become 184 px each; + follows the last tab | `04-sizing-before-after.png` |
| 1, 2, 5, 10 and 25 tabs | One or two tabs stay 184 px. Five compress to about 160 px. Ten and 25 hold 128 px, and the strip scrolls with the active tab in view | `05-sizing-tab-counts.png` |
| Pinned tab, pane count, long title, file and Ask Glyph; four appearances and compact density | The pinned *Production* tab is 126 px and the other five 135 px. The long title is cut with an ellipsis and the pane count stays visible. Carbon, Graphite, AMOLED and Light have the same geometry. Compact tabs are 31 px, with the active underline at the bar's edge | `06-sizing-appearances.png`, `08-sizing-six-tabs-window.png` |
| 220 px | Four tabs compress to about 201 px | `07-sizing-184-vs-220.png` |
| Terminal active (*Split*), file active (no actions), split terminal active (*Switch pane*, 89 px against 42) | Every tab starts at the same x in all three | `10-sizing-actions-reserve.png` |
| Windows of 1000 and 760 px | At 1000 px, 25 tabs show about two and a half, with the active one in view. At 760 px the sidebar overlays part of the strip; that overlay mode already existed | `09-sizing-25-tabs-1000.png` |
| Accessibility presses closing 4 of 10 tabs | The six left re-compress to about 134 px: no hold | — |

**Not verified natively.** The driver's posted clicks do not land and it cannot hover ([DEV_PROFILE](DEV_PROFILE.md)). Both behaviours below are covered by tests and listed in [ACCEPTANCE.md](ACCEPTANCE.md):
- the width hold while closing with the pointer;
- the tooltip for a cut-off title.

**Observed for the next step:** at 10 or more tabs nothing said how many tabs were hidden, or on which side, and the strip's edge could show a blank sliver of a tab that had scrolled off. Both are addressed in §5.

## 4. Continuity across restarts, folders and reopening

Defects found while building, each fixed:
- **A docked chat could open in the wrong terminal.** A terminal's chat is saved under its tab's id (`tab-N`), but a restart numbered the tabs 1…n again. After closing tab 2 and restarting, the old tab 3 became tab 2 and opened tab 2's chat.
  - Each tab now keeps its id across restarts. Sessions saved before that are numbered as they were, and repeated or invalid ids are repaired.
  - A new tab never takes an id used earlier (the next id is saved), nor one whose saved chat still exists.
- **A reopened tab got a new id**, so Reopen Closed Terminal lost its chat. It now takes its id back, unless an open tab has it, so two tabs never share an id.
- **Editor tabs were forgotten after visiting a folder** (seen in PHASE10B §8 and §9). The workspace follows the terminal, and arriving in a folder recorded an empty list for it. A workspace's tabs are now recorded only when they change while it stays current (`createEditorTabsRecorder` in `src/workspace/editorContinuation.ts`).
- **An untouched placeholder counted as unsaved.** `unsavedKind` (`src/editor/dirtyStore.ts`) reads what closing would lose without loading the editor: unsaved edits, text in a file deleted on disk, or a new file once typed into. Undoing back to the start clears it.
- **Titles fell back to "Terminal N" on restart** (found natively). Only titles typed by hand were saved, so after a restart every tab but the active one showed *Terminal N*. Once ids were kept, that became *Terminal 31*. A tab's title is now saved whether it was renamed or taken from its folder. An automatic title still follows the folder once its tab is active.
- **A renamed tab lost its name when reopened** (found natively). Reopen Closed Terminal did not keep the renamed flag, so the reopened tab took its folder's name the next time it was active. The flag now survives every way a tab closes (×, the tab's menu, its last pane) and both kinds of reopening (live, or as a new shell).

## 5. One tab order, indicators and overflow

- **One order.** `visualTabOrder` (`src/shell/tabOrder.ts`) is the order the strip shows: pinned Ask Glyph, pinned files, terminals (pinned first), other files, Settings, then Ask Glyph. These use it, so "the third tab" is the third one the person sees:
  - ⌘1–9;
  - Ctrl+Tab and Ctrl+Shift+Tab, also *Next tab* and *Previous tab* in the Command Center;
  - the Tab Navigator.

  Before, ⌘1–9 counted terminals and then files, ignoring where pinned files, Settings and Ask Glyph sit.
- **Ctrl+Tab from any field** (defect found natively). Ctrl+Tab did nothing while the editor or the Ask Glyph composer had focus, because the shortcut scope kept every key inside fields. Tab chords now step through tabs from any field outside a dialog. Monaco binds only Tab and ⇧Tab, so nothing is taken from it.
- **Indicators**, following CORE (● running, • unsaved):
  - A terminal shows a running dot while any of its panes runs a command that shell integration reported starting. Nothing is inferred from process names or CPU use.
  - A file shows an unsaved dot when closing it would lose text (§4).
  - Both are in the tab's accessible name, for example *relay, 3 panes, running* and *index.ts, unsaved changes*.
  - Pinned terminals keep room for the dot, so a command starting never changes their width.
- **Overflow.**
  - The strip fades out on each side that has tabs out of view. A revealed tab stops just clear of the fade.
  - A control beside + shows how many tabs are out of view, for example *4 ⌄*. Its name says the same: *Show all 10 tabs. 4 are out of view.* When a hidden tab runs a command, the name adds *1 running* and the control shows a dot. A tab counts as in view once half of it shows.
  - The control opens the Tab Navigator.
  - Once shown, the control stays until the tabs fit beside it, so it never flickers at the threshold. When the tabs overflow by less than half a tab, it shows without a count.
  - The strip keeps its scroll position when background tabs change. It reveals the active tab when the active tab changes or moves.
- **Reduced motion.**
  - Revealing a tab sets the scroll position at once, with no smooth scrolling, and the fades are static masks.
  - The control's colour change uses `--glyph-change`, which is 0.01 ms under reduced motion. Tab chips and actions already drop their transitions there.
  - Trackpad and wheel scrolling are the system's own.

## 6. Tab Navigator

**Opening it:** ⌘⇧A (Ctrl+Shift+A), the overflow control, the *Show all tabs* command, or typing `tabs:` (also `tab:` or `t:`) in the Command Center. ⌘⇧A again closes it; from another scope it switches to tabs.

It replaces the Quick Switcher (`src/switcher/QuickSwitcher.tsx`, removed), which ⌘⇧A used to open and which listed titles only.

**Rows** (`src/command-palette/tabNavigator.ts`):
- **Order.** The most recent tab comes first and the current tab last. ⌘⇧A then Return goes back to the previous tab; doing it again flips between the last two.
- **Each row says what Glyph has observed.**
  - Terminals:
    - the SSH host, or *Remote shell*;
    - the focused pane's folder, shortened to `~` only when local;
    - its branch, only for a verified local shell, from Source Control's observed heads (no new Git reads);
    - the running command as the status bar shows it, with sensitive commands hidden, and whether it is a coding agent;
    - the pane count, and whether the tab is pinned or current.
  - Files: the path (host:path when remote), the branch for local files, the unsaved state, and whether the tab is pinned or current.
  - Settings and Ask Glyph.

**Searching.** Rows match on:
- the title, the file name or path, the folder;
- the workspace, repository, branch or host;
- *local*, *remote* or *ssh*. *local* matches only shells verified as local; a shell whose location is unknown matches neither.
- the running command, *agent*, *pinned* or *split*.

**Behaviour:**
- **Default results unchanged.** Tab rows appear only in the `tabs:` scope, and choosing one is not recorded in the Command Center's history.
- **Focus.** Choosing a terminal returns keyboard focus to its focused pane.
- **No close action** in the navigator (operator decision, 2026-12-24).
- The recent order is kept in memory for the current run, for at most 256 tabs.

## 7. Close other tabs and tabs to the right

A tab's menu offers *Close other terminals* and *Close terminals to the right* on a terminal, and *Close other files* and *Close files to the right* on a file (`src/shell/bulkClose.ts`). The menu opens with a right-click, or with Shift+F10 or the Menu key on a focused tab.
- **Keyboard.** The menu opens with its first item focused. Arrows, Home, End and typed letters move through it, skipping disabled items. Esc gives focus back to the tab, and Tab leaves the menu.
- **Focus after a question** (found natively). When a menu action asks first (running work, unsaved text), focus goes back to where it was before the menu opened once the question is answered, unless it has moved on, for example into the terminal now shown. Before, the dialog returned focus to the menu item it had replaced, which no longer existed, so focus was lost. This applies to the single *Close* of a file too.
- **Within the tab's own kind.** Terminals and files are separate runs in the strip, and Glyph always keeps one terminal tab. A close across kinds from a file would end every shell and start a new one. Settings and Ask Glyph are never closed this way.
- **Pinned tabs stay**, as they have no close button.
- **"To the right" means what the strip shows to the right.** Pinned files sit before the terminals, so every other file is to their right.
- An item with nothing to close is disabled.
- **Terminals:**
  - Idle tabs close without a question, as × does.
  - When observed work runs in any of them, one question comes first. Work is a command, a coding agent, an SSH connection or a remote command.
  - The question names what runs, by kind (*1 coding agent and 2 commands are still running in them*), and lists each item with what closing does to it under the closed-terminal retention setting: *Keeps running unseen for 2 minutes after closing*, or *Closing ends it*. A remote connection says whether it stays open, and that remote work stops unless it runs in tmux, screen or nohup. *Keep tabs open* is the default: it is focused, and Esc or a click outside chooses it.
  - Glyph keeps at most 3 closed terminals running. Busy tabs close last, so they are the ones kept. The question names any busy tab past the limit, and any shell closed earlier that this close would end.
  - One notice covers them all, for example *Closed 41 terminals: 3 of their shells keep running for 2 minutes; the rest were ended*, with *Reopen*. Reopen brings back every tab still remembered (Glyph remembers the last 10 closed), in strip order, and leaves the current tab current. Closing a single tab this way gives the notice × gives.
- **Files:** one *Save*, *Don't save*, *Cancel* question covers every unsaved file among them. Cancel closes none. A file that fails to save stays open, and a notice says why.
- If the current tab closes, the tab whose menu was used takes its place.

## 8. Grouping: deferred

Optional tab grouping is deferred unless real-world validation shows a need (operator decision, 2026-12-24). Tab colours, pinning and the navigator's search cover the cases seen so far.

## 9. Tests and mutations

**New test files:**
- `tabOrder.test.ts` (4): the visual order, stepping with wrap, the active tab's ref, and files in strip order.
- `tabHistory.test.ts` (3): recent order, revisits moving to the end, and the 256-tab bound.
- `tabNavigator.test.ts` (9): what rows show and match for local, remote and unknown shells, files and the other tabs; sensitive commands hidden; agents named; recent-first order.
- `observedHeads.test.ts` (2): the deepest repository containing a folder, and a lost repository dropped.
- `bulkClose.test.tsx` (13): targets, the plan under each retention setting and the live limit, the confirmation store, the terminal and file routines, and the dialog's wording, default and Escape.

**Extended:**
- `TabBar.test.ts`: indicators; overflow fades and count; the reveal rules; the menu's bulk items in strip order; the keyboard menu; focus after a question.
- `useTerminalTabs.test.ts`: kept ids, reopening with an id, titles across restarts, `closeTabs` (one update, Recently closed order, the notice, Reopen order, the live limit, a fresh tab when every tab closes, calls in one tick), and names kept through reopening.
- `editorContinuation.test.ts`, `dirtyStore.test.ts`, `CommandPalette.test.ts` and `shortcutScope.test.ts`.

**Mutations:** 101, each caught when added and again in one full re-run before the checkpoint commit, by the tab test files (`TabBar`, `tabOrder`, `tabHistory`, `useTerminalTabs`, `closedTerminals`, `editorContinuation`, `dirtyStore`, `CommandPalette`, `query`, `tabNavigator`, `observedHeads`, `shortcutScope`, `bulkClose`). They cover:
- the tab bar's reveal, fades, count and reserve;
- the visual order and stepping;
- indicators;
- id continuity, titles and names through restart and reopening;
- the editor-tab recorder;
- the Command Center's scope-only, transient and order rules;
- the navigator's provenance rules (remote folders, unverified shells, branches, agents, hidden commands);
- the recent order;
- the Ctrl+Tab scope;
- bulk close: targets, pinned tabs, strip order, the plan, the question, the file routine, the notice, Reopen order, keyboard menu and focus return.

## 10. Native verification

Sandbox with the `relay` fixture, Carbon, 1440 × 900 unless stated. Keyboard focus was read with the driver's new `focused` verb (`design/phase08b/tools/ax.swift`), so no item had to be pressed to find out where focus was.

| Check | Result | Evidence |
|---|---|---|
| Indicators and overflow in Carbon, Graphite, AMOLED, Light and compact density | Each shows the fades, a running dot (accent), an unsaved dot (neutral) and the count, with the active tab in view | `11-indicators-overflow-appearances.png` |
| 10, 25 and 50 tabs | The active tab stays in view; counts 4, 19 and 44, with a dot while a hidden tab runs a command (*Show all 25 tabs. 19 are out of view, 1 running.*) | `12-overflow-10-25-50-tabs.png` |
| ⌘⇧A | *tabs:* with the *Clear Tabs filter* pill. Recent first, the current tab last; hints *running · 3 panes* and *current*; the footer shows the selected row's path and branch | `13-navigator-rows.png` |
| Navigator at 50 tabs | Fully drawn in the first capture after the key press (0.24 s, capture time included). *index* puts index.ts first | `14-navigator-50-tabs-search.png` |
| Overflow control pressed through accessibility | Opens the navigator | — |
| Enter on a terminal row, then typing | The command ran in that tab's focused pane | — |
| ⌘⇧A, Return, twice | Flips between the last two tabs | — |
| Ctrl+Tab from the editor and Ask Glyph | index.ts → Ask Glyph → the first tab (wraps); Ctrl+Shift+Tab steps back | `23-ctrl-tab-steps.png` |
| Shift+F10 on a tab | The menu opens below the tab with the first item focused. Down, End, Up, Home and typed letters move as described. Esc closes it and focus returns to the tab | `15-tab-menu-bulk-close.png` |
| *Close terminals to the right* with `sleep 300` in one of six | *Close 6 terminals while work is running?* lists `sleep 300`: *Keeps running unseen for 2 minutes…*; *Glyph keeps 3 closed terminals running for 2 minutes; the shells of the other 3 end now.* Keep tabs open is focused | `16-close-question-running-work.png` (rebuilt wording) |
| Esc in that question | Nothing closes; focus returns to the tab (after the fix in §7) | — |
| Close 6 terminals | One notice: *3 of their shells keep running…*. ⌘⇧T brings back the busy tab live: the status bar shows *Running sleep 300 · 4m 16s* | — |
| *Reopen* in the notice after closing six renamed tabs | All six return in their strip order (busy, t2, t5, t3, t6, t4); the current tab stays current | `18-reopen-strip-order.png` |
| 41 idle terminals closed from one tab's menu | No question; one notice: *Closed 41 terminals. 3 of their shells keep running for 2 minutes; the rest were ended.* | `17-closed-41-terminals-notice.png` |
| *Close other files* with README.md unsaved and main.c clean | One question, *Save changes to README.md?*. Esc closes nothing and returns focus to index.ts. *Don't save* closes both; README.md on disk is unchanged | `19-close-other-files-unsaved.png` |
| The last terminal's menu | *Close terminals to the right* is disabled and End skips to *Close other terminals* | — |
| Windows of 1000 and 760 px | At 1000 px the active tab stays in view with the fades and the count. At 760 px the sidebar overlays part of the strip, as before this work, and the count stays | `20-narrow-1000.png`, `21-narrow-760.png` |
| Three tabs | 184 px each (186 px pitch); + follows the last tab; no fade or count | `22-three-tabs-184.png` |
| Restart | Titles return, renamed or automatic | — |
| Rename *api*, close with ×, ⌘⇧T, select it | Still *api* | — |

## 11. Not verified natively, and observations

**Not verified natively:**
- **Reduced motion:** the system setting is the operator's and was not changed. The rules are in §5: no smooth scrolling, static fades, and transitions that collapse under reduced motion.
- **Focus rings in captures:** WebKit does not match `:focus` in a window that is not key, and the driver never activates the sandbox. Keyboard focus was therefore read through accessibility, not seen in captures.
- **Pointer-only behaviour:** right-click, drag reordering and hover tooltips. The driver's posted clicks do not land and it cannot hover. The menu was opened from the keyboard instead.
- **Coding agents in a bulk close:** none was run in the sandbox, as that would mean an unauthorized billable request. The agent wording is covered by tests.
- **Remote sessions in a bulk close:** no SSH host is available to the sandbox. Covered by tests.

**Observations for real-world validation:**
- Tabs in the same folder share a title, so with many of them the navigator's rows look alike. The row's footer, its hints and the recent order still tell them apart; real use will show whether a position or pane hint is needed.
- Fuzzy matching in the Command Center also matches terminal rows on scattered letters (for example *index*), ranked below the real match, as it does for every kind of row.
