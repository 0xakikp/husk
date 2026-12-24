# True terminal Focus Mode (operator brief 2026-12-24)

Requirement: [ENGINEERING_ROADMAP](ENGINEERING_ROADMAP.md) §True terminal Focus Mode. Code: `src/shell/focusMode.ts`, `src/shell/FocusMode.css`, the Focus bar in `src/shell/TabBar.tsx`, the dock in `src/shell/WorkspacePanels.tsx`, and the wiring in `src/App.tsx`.

This checkpoint is the behaviour. The operator's Focus Mode Visual Refinement brief (2026-12-24) replaces the Focus bar's look next: §6.

## 1. What it replaces

Until now Focus closed the sidebar and solo-maximized the focused pane of a split. Restore reopened the sidebar and undid only that maximize. It left the title bar, rail, status bar, tab bar, docked Ask Glyph and outline as they were. Soloing the pane conflicted with the brief's "keep splits", and every restore depended on undoing state changes correctly.

## 2. Design

**Presentation only.** Focus Mode sets `data-focus-mode` on the app root, and `FocusMode.css` hides the chrome with `display: none`. Focus changes none of the following:
- the sidebar's open state, view or width;
- the dock tab, the composer's open state, its side or width;
- the pane maximize;
- visibility preferences.

Leaving it is therefore an exact restore by construction. Nothing hidden unmounts: commands, AI requests, drafts, editor buffers and terminal sessions carry on.

**Hidden while active:**
- the title bar row: brand, sidebar toggle, the workspace and context breadcrumb, Jump to…, Ask Glyph and Side by side;
- the rail and the sidebar, with the Working Set, the session outline (Timeline) and the sidebar's inspectors;
- the file path bar;
- the docked Ask Glyph beside the terminal and beside the editor;
- the Notes, Logs and details (Context, Kubernetes, Docker) dock, parked through the dock's existing parking path;
- the port, Git-activity and workflow-suggestion strips, and the workflow draft bar;
- the status bar.

**Kept:**
- every split, with its pane headers;
- the command-failure, environment-warning and sensitive-output strips, which carry safety information;
- toasts and dialogs;
- the Ask Glyph, Settings and editor tabs.

**The tab bar is the only chrome**, so it takes on the title bar's duties:
- its empty space is the window's drag region (tabs and buttons never are);
- on macOS it leaves the traffic lights the title bar's own inset (82 px in CORE, 88 px in the classic look);
- on Windows and Linux it carries the window controls.

The new-tab button and the layout actions step aside; Exit Focus sits at the far end. When Ask Glyph has reviews waiting, a **Review · N** control stays in sight. Choosing it ends Focus and shows the composer, where the reviews are. It never approves anything.

**Entering and leaving:**
- the tab bar's Focus action, on a terminal tab;
- the Command Center's Enter Focus Mode and Exit Focus Mode;
- ⌘⇧Enter on macOS, Ctrl+Shift+Enter elsewhere.

The shortcut works from the terminal and from anything that takes no text. Text fields, the editor (Monaco's "insert line above"), dialogs and menus keep the chord. **Escape is never used**: it belongs to the program in the terminal.

**The keyboard stays where the user is.** Entering or leaving moves keyboard focus only when the change hid the focused control (the pane's Focus action, the sidebar, the docked Ask Glyph), when nothing holds focus (Exit Focus removes itself), or when focus was left in the closing Command Center. It then goes to the focused terminal, or to the selected tab when no terminal is showing.

**Asking for hidden chrome ends Focus first:**
- ⌘B shows the sidebar; a sidebar view opens on that view;
- ⌘⇧L or the Command Center's composer command shows the docked composer and puts the keyboard in its message field, including when it was open but hidden;
- any request that opens the composer (Investigate, Ask about this pane, Ask more);
- Open logs, a note or details in the dock.

**One resize per transition.** The layout changes in one frame, with no transition. Each terminal's fit runs on one trailing timer 180 ms after its size last changed, so every pane is fitted, and its PTY resized, once on entering and once on leaving.

**Reduced motion:** Focus itself never animates. The composer's fade back in on leaving is its usual entrance, which is already off under reduced motion.

Focus Mode is not remembered across restarts.

## 3. Tests and mutations

- `focusMode.test.ts`:
  - the chord on each platform, by key or physical key, and never Escape, Alt, the other platform's modifier or a missing Shift;
  - the scope: fields, the editor, dialogs and menus keep the chord;
  - the stylesheet hides exactly the listed chrome, never a terminal or a safety strip, with no transition.
- `TabBar.focus.test.ts`:
  - the minimal bar and working tabs;
  - drag regions only on empty space;
  - the traffic-light inset on macOS and window controls elsewhere;
  - the review control's wording and behaviour;
  - the ordinary bar outside Focus.
- `TabBar.test.ts`: the Focus action enters Focus Mode, carries its chord and keeps its reserved width.
- `WorkspacePanels.test.tsx`:
  - the dock is parked without remounting and comes back with its draft;
  - Open logs, a note or details end Focus, and only in Focus;
  - only the suggestion strips step aside.
- `reviewIndicatorItems.test.ts`: the review count across conversations, the way each indicator lists them.
- `focusMode.test.ts` also covers where the keyboard goes after a toggle and, at source level, App's reveal of Ask Glyph (Focus is committed before the composer takes the keyboard).
- `GlyphCarbonShell.test.ts` and `TabBar.focus.test.ts`: the Focus bar's traffic-light inset equals the title bar's, in CORE and in the classic look.
- `bubbleStore.test.ts` and `TerminalAiComposer.interactions.test.ts`: the composer's focus request goes through the input-ownership rules, or brings its detached chat forward.
- `terminalPanes.view.test.tsx` and `Terminal.contextMenu.test.ts`: every pane of the shown tab is visible to the registry, focused or not (§5).
- `CommandPalette.test.ts`: the Command Center returns the keyboard to where it was opened from, only when a command left it nowhere (§5).

**Mutations:** 75 hand-written mutations across the shortcut, the scope, the Focus bar, the dock, the stylesheet, the keyboard rules, the inset, the pane visibility fix, the Command Center fix, the composer reveal and the review count. All are caught. The last full run applied 73; the other two were then pointed at the final form of their line and were caught on their own. The harness is described in §4.

## 4. Native verification

The isolated sandbox build, on the synthetic `relay` workspace: a three-pane split with a small Python SIGWINCH counter in each pane, which prints each resize and the new size, and the fixture AI server (synthetic replies, 260 ms per chunk, so a reply is still streaming during a transition). Evidence: `design/review/focus/`.

| Check | Result |
|---|---|
| Entering with ⌘⇧Enter from a terminal | Title bar, rail, sidebar, docked Ask Glyph and status bar hidden; the three splits kept. Each pane printed exactly one resize (95×30, 44×30, 44×30). |
| Pane 1 over nine transitions | Nine resizes, one per change, alternating between the Focus and normal sizes. |
| Leaving with Exit Focus, with ⌘⇧Enter, entering from the Command Center | One resize per pane that can fit (§5, narrow panes). The keyboard lands in the focused terminal. |
| An AI reply streaming through Focus | Not cancelled (the fixture logs any client cancel and logged none). The reply completed, and an unsent draft, "draft kept through Focus", was still in the composer. |
| Escape in Focus, with `cat -v` in the pane | Reached the program twice (`^[x^[y`), and Focus stayed on. Two ⌘⇧Enter presses toggled Focus without sending Enter to `cat`. |
| ⌘B in Focus | Ended Focus and showed the sidebar; the keyboard stayed in the terminal. |
| ⌘⇧L in Focus | With Ask Glyph closed: ended Focus and opened it. With it open but hidden: ended Focus, showed it and put the keyboard in its message field. |
| Keyboard focus | Stayed in the pane the user was typing in when entering with the chord. Returned to the terminal after a Command Center entry. |
| macOS traffic lights | Clear of the first tab with the 82 px CORE inset. Before the fix, CORE's tab-bar padding overrode the inset and the lights covered the first tab. |
| Quitting with work running | The quit review lists the running commands above Focus. |

The harness for the mutations is a scratch script run from the worktree. Each mutation edits one source file, runs the Focus test files, and restores the file. The run left no backup files.

## 5. Defects found while verifying, and limits

**Two older defects, fixed here:**
1. **Unfocused split panes were never fitted.** Since October 2026 (`4722970`), fitting has required the registry's `visible` flag, and `TerminalView` set it from `active`, which is the focused pane. So every pane but the focused one kept its old grid: 80×24 after a restart, clipped rather than wrapped, and with no resize when its pane changed size. `TerminalView` now takes `visible`, which `PaneView` sets for every pane of the shown tab. After the fix, a restored split fits as 68×27, 30×27 and 30×27 (evidence 01).
2. **The Command Center left the keyboard nowhere** after a command that does not move focus itself, for example Toggle file explorer. The palette claims its field before Radix records the element to return to, so Radix could only refocus the removed field. The palette now remembers the element it was opened from. It returns focus there only when the command left focus on the page or in the closing palette, and only if that element is still on screen. A command that moved focus keeps it.

**Limits:**
- **Narrow panes.** A pane narrower than 20 columns keeps its last grid. This is the registry's existing scrollback guard against reflowing history into a tiny grid. With Ask Glyph docked at 1440 px, the outer two panes of a three-pane split are under 20 columns. They keep the grid they last had, clipped, until they are wide enough again, so after a Focus round trip that grid can be the Focus width.
- **`%` at the top of restored panes.** At launch, a restored pane's shell starts at 80×24, before the pane is measured. zsh's end-of-line mark (an inverse `%`) and a blank line can then sit above the first prompt. This predates Focus Mode and also shows on the focused pane. Follow-up: spawn the PTY at the measured size.
- **Pane focus follows the pointer and the pane commands,** not keyboard focus moved by Tab or by assistive technology. Moving into another pane that way leaves the app's active terminal unchanged, so Ask Glyph would still target the old pane. This predates Focus Mode and is scheduled with the Production Guard interim fixes, as target identity ([PRODUCTION_GUARD](PRODUCTION_GUARD.md)).
- **Covered by tests only:**
  - the Windows and Linux window controls in the Focus bar;
  - the review cue;
  - dragging the window by the Focus bar (the driver cannot drag, and the sandbox is never activated).
- **⌘A in Ask Glyph did not select all under the driver.** The app menu has Select All, and the driver sends keys to an app that is never activated; this has not been checked with a real keyboard.
- **The appearance and window-size passes move to §6,** because the refinement redesigns the bar.

## 6. Next: the visual refinement (operator brief 2026-12-24)

The bar above still reads as an application toolbar. The refinement gives Focus Mode its own CORE look:
- **A, Stealth:** a compact, recessed strip.
- **B, Floating Navigator:** a compact selector for the active tab, with its title and pane count, that opens the Tab Navigator. All keyboard tab switching is kept, the native window controls stay reachable, and Exit Focus is minimal.
- **C, Pure Terminal:** no persistent navigation, a discreet accessible Exit Focus, and navigation shown on intentional interaction.

B is the preferred start, and C a possible optional immersion setting. The refinement also covers the split-pane headers, the focused-pane indicator, spacing, typography and dividers. The constraints:
- normal mode's relaxed tab sizing is unchanged;
- no extra borders, gradients, animations or oversized floating controls;
- the same state preservation and one resize per transition;
- reduced motion and keyboard access are respected;
- A, B and C are captured natively in all four appearances before the final treatment is chosen.
