# True terminal Focus Mode (operator brief 2026-12-24)

Requirement: [ENGINEERING_ROADMAP](ENGINEERING_ROADMAP.md) §True terminal Focus Mode, §Focus Mode visual refinement and §The Focus Capsule. Code: `src/shell/focusMode.ts`, `src/shell/FocusMode.css`, the Focus row in `src/shell/FocusBar.tsx` and `FocusBar.css` (mounted by `src/shell/TabBar.tsx`), the capsule's CORE tokens in `src/styles/glyph.css`, the anchored Tab Navigator in `src/command-palette/CommandPalette.tsx` and `src/shell/GlyphCarbonShell.css`, the dock in `src/shell/WorkspacePanels.tsx`, and the wiring in `src/App.tsx`.

§1–§5 are the behaviour (checkpoint `0a40855`). §6 is the look: the visual refinement and the Focus Capsule, from three operator briefs of 2026-12-24.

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

**One row replaces the tab strip** (§6). The strip stays mounted but hidden, so its state and listeners survive Focus. The row is the only chrome, so it takes on the title bar's duties:
- its empty space is the window's drag region (its controls never are);
- on macOS it leaves the traffic lights the title bar's own inset (82 px in CORE, 88 px in the classic look);
- on Windows and Linux it carries the window controls.

In the row:
- **The Focus Capsule**, at the window's centre, names the active tab: its icon, title, pane count and a dot while a command runs. It is shown for as long as Focus is on. Choosing it, or ⌘⇧A, opens the Tab Navigator, which drops from under it. ⌘1–⌘9 and the other tab shortcuts work as before.
- **Exit Focus**, at the far end.
- When Ask Glyph has reviews waiting, a **review control** with the count. Choosing it ends Focus and shows the composer, where the reviews are. It never approves anything.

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
  - one row replaces the strip, and its Focus Capsule names the active tab and opens the Tab Navigator;
  - the strip stays mounted behind the row, so its tabs and state survive Focus;
  - the capsule follows whatever tab is active, says when the Tab Navigator is open, and marks a running command or an active file's unsaved text as the tab's chip does;
  - drag regions only on empty space, and no strip menu from the row;
  - the traffic-light inset on macOS and window controls elsewhere;
  - the review control's wording and behaviour;
  - the ordinary bar outside Focus.
- `FocusBar.test.tsx`:
  - the capsule: the title, the pane count and the running dot, left out when there is one pane or nothing runs; a file's own icon and state; a long title kept whole for the tooltip and the accessible name;
  - a minimal, named Exit Focus with its shortcut, and the waiting review;
  - the stylesheet: centred on the window, one opaque, lifted surface with no veil, glass or blur, always shown, and states that change only its fill; no motion but the Tab Navigator's drop;
  - pane headers restyled only inside Focus, and the normal strip's sizing left alone;
  - the wiring: App tells the tab bar about Focus and the Tab Navigator, and in Focus anchors the palette to the capsule; the dialog host passes the anchor on to the palette.
- `glyphAppearances.test.ts`: in every appearance the capsule's fill is opaque, and on the dark canvases it stands at least 1.3:1 off the canvas. Its lift has two layers, the ambient one blurred 24 px or more, and its height plus two insets equals the header's in both densities.
- `GlyphCarbonShell.test.ts`: in Focus the Tab Navigator drops from the capsule, just under it, and stays hidden once it has risen.
- `TabBar.test.ts`: the Focus action enters Focus Mode, carries its chord and keeps its reserved width.
- `WorkspacePanels.test.tsx`:
  - the dock is parked without remounting and comes back with its draft;
  - Open logs, a note or details end Focus, and only in Focus;
  - only the suggestion strips step aside.
- `reviewIndicatorItems.test.ts`: the review count across conversations, the way each indicator lists them.
- `focusMode.test.ts` also covers where the keyboard goes after a toggle and, at source level, App's reveal of Ask Glyph (Focus is committed before the composer takes the keyboard).
- `GlyphCarbonShell.test.ts`, `FocusBar.test.tsx` and `TabBar.focus.test.ts`: the Focus row's traffic-light inset equals the title bar's, in CORE and in the classic look.
- `bubbleStore.test.ts` and `TerminalAiComposer.interactions.test.ts`: the composer's focus request goes through the input-ownership rules, or brings its detached chat forward.
- `terminalPanes.view.test.tsx` and `Terminal.contextMenu.test.ts`: every pane of the shown tab is visible to the registry, focused or not (§5).
- `CommandPalette.test.ts`:
  - the Command Center returns the keyboard to where it was opened from, only when a command left it nowhere (§5);
  - it also does so when its host removes it as it closes, as happens with motion off (§6), and never takes the keyboard from a palette that is open again;
  - anchored, it drops from the Focus Capsule and keeps where it opened until it has closed.

**Mutations:** 151 hand-written mutations across the shortcut, the scope, the Focus row and its capsule, the capsule's material and geometry tokens, the Tab Navigator's anchoring, the dock, the stylesheet, the keyboard rules, the inset, the pane visibility fix, both Command Center fixes, the composer reveal and the review count. All are caught. The last full run applied all 151 and caught 149. The other two (a file tab's unsaved state in the capsule, and the dialog host passing the anchor to the palette) then got tests of their own, and both were caught when run again. The harness is described in §4.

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
- **`%` at the top of restored panes.** At launch, a restored pane's shell started at 80×24, before the pane was measured. zsh's end-of-line mark (an inverse `%`) and a blank line could then sit above the first prompt. This predated Focus Mode and also showed on the focused pane. **Fixed (2026-12-24):** a new shell waits for its pane's first measurement, up to 1.5 s, and starts at that grid (`terminal/registry.ts`; `registry.spawnSize.test.ts`, six mutations caught). Natively, a restored three-pane split opened with each prompt on the first line, and `stty size` printed 27 68, 27 30 and 27 30 (evidence 34). A pane in a background tab is measured only when it is shown, so its shell still starts at 80×24 after the wait. A narrow split pane in a background tab can therefore still show the mark.
- **Pane focus followed only the pointer and the pane commands,** not keyboard focus moved by Tab or by assistive technology, so Ask Glyph could target the old pane. This predated Focus Mode. It is fixed with the Production Guard interim fixes, as target identity ([PRODUCTION_GUARD](PRODUCTION_GUARD.md) §7).
- **Covered by tests only:**
  - the Windows and Linux window controls in the Focus bar;
  - the review cue;
  - dragging the window by the Focus bar (the driver cannot drag, and the sandbox is never activated).
- **⌘A in Ask Glyph did not select all under the driver.** The app menu has Select All, and the driver sends keys to an app that is never activated; this has not been checked with a real keyboard.
- **The appearance and window-size passes are in §6,** with the Focus Capsule that replaced this bar.

## 6. The look: the visual refinement and the Focus Capsule (operator briefs 2026-12-24)

Three briefs, in order:
1. **Visual refinement.** The Focus bar still read as an application toolbar. Explore A Stealth, B Floating Navigator (preferred) and C Pure Terminal (a possible immersion setting) natively in all four appearances, then choose.
2. **The Focus Capsule.** A floating capsule at the top centre, after the raised floating tab bars of modern iPhone apps (not a Dynamic Island). It shows the active group's icon, title, pane count, a running-process cue and a minimal chevron. It is always visible in Focus, opens the existing Tab Navigator with an anchored animation, and the row has no full-width toolbar background.
3. **The capsule's surface.** The first capsule read as a conventional pill-shaped dropdown. Refine the surface itself:
   - a height of about 34–38 px with generous padding;
   - an elevated surface distinct from the canvas, with an ambient shadow and edge highlights;
   - never glossy or decorative.

   Explore A, a soft elevated solid; B, translucent glass; and C, a minimal layered material. Capture all three natively in all four appearances, then choose.

### Direction study (brief 1)

One sandbox build carried all three directions. Evidence `focus/06`–`09` has one sheet per appearance, with rows for normal mode, A, B, C, and C with its navigation revealed.
- **A, Stealth,** kept every tab in a recessed strip and still read as a toolbar.
- **B, the Floating Navigator,** was chosen: a compact selector for the active tab, with its title and pane count, that opens the Tab Navigator.
- **C, Pure Terminal,** hid navigation until asked for. Brief 2 made the capsule permanently visible, so C's hidden navigation was dropped and no immersion setting was added.

### Material study (brief 3)

One sandbox build carried the three materials and a temporary chord that switched the material and the height (34, 36 or 38 px). The chord and the two rejected materials were removed before the final build.

Evidence:
- `focus/10`–`13`: one sheet per appearance, with rows A, B and C and columns 34, 36 and 38 px, at 2×.
- `focus/14`: A, B and C at 36 px side by side in all four appearances.

**The diagnosis, measured on the native captures.** The first capsule was #1b1d1e on a #0e0f10 canvas in Carbon, about 1.2:1. In Pitch Black it was #0d0e10 on black. In Light it was white on #f9fafb, so only its hairline showed it.

| Material | Verdict |
|---|---|
| A, soft elevated solid | **Chosen.** Clearest separation in every appearance. By tone it stands about 1.5:1 off the canvas in Carbon, 1.4:1 in Graphite and 1.34:1 in Pitch Black, with a top-edge highlight and a faint rim. In Light it is a white surface lifted by a contact shadow and a soft ambient one. |
| B, translucent glass | **Rejected.** Nothing ever passes behind the capsule, which sits in its own row above the panes, so a backdrop blur has nothing to sample. The glass came out as a tint: in Carbon it matched A, in Graphite it turned the slate neutral grey, and its translucent fill left a halo around the running dot. CORE also keeps Glass exploratory ([CORE](CORE.md)), and Phase 05 rejects glass layers. |
| C, minimal layered | **Rejected.** Its quieter plate sat closer to the canvas in the dark appearances. Its crisper hairline read nearer the outlined dropdown the brief rejects, and the identity disc added a second shape. |

**Height.** At 34 px the capsule was tidy but tight. At 38 px it left only 5 px above it and made the 13 px text look small. The final is 37 px, which keeps the 36 px proportions and the same 6 px above and below. That makes the row exactly the header's height (49 px), so the capsule sits on the header's centre line, where Jump to… sits in normal mode. In compact density it is 30 px in the 42 px header.

### The Focus Capsule as built

**The row:**
- one row in place of the strip, on the canvas, with no fill, rule or shadow of its own;
- the header's height;
- the strip stays mounted, hidden.

**The capsule:**
- **Placement:** centred on the window, not on the row the traffic lights shorten.
- **Shape and spacing:**
  - 37 px tall and fully rounded;
  - 16 px before the icon, 14 px after the chevron, and 10 px between icon, title, pane count and chevron.
- **Type:** a 13 px medium title and a 12.5 px secondary pane count.
- **Width:** at most half the window or 480 px. A shortened title stays whole in the tooltip and the accessible name ("relay, 3 panes, running. Show all tabs").
- **Running cue:** a badge on the icon, ringed in the capsule's fill, so a command starting or stopping never moves the capsule.

**The material**, as CORE tokens in `styles/glyph.css`:
- `--glyph-capsule`: an opaque fill, 5% of the text tone over the raised surface, and white on paper;
- `--glyph-capsule-edge`: a top-edge highlight and a faint inner rim, with a dark outer edge in Carbon and Graphite, and on paper a 7% hairline;
- `--glyph-capsule-lift`: a contact shadow and a soft ambient one.

Hover and pressed change only the fill. Nothing in the row animates or changes size, so the capsule never resizes a terminal.

**The Tab Navigator** is the existing searchable navigator, opened by the capsule or ⌘⇧A:
- in Focus it drops from under the capsule (`--glyph-panel`, 220 ms) and rises back (`--glyph-change`, 160 ms);
- reduced motion and Animations off cut both to nothing;
- whether it is anchored is fixed when it opens, so ending Focus while it is open does not move it.

**The far end:**
- Exit Focus, and any waiting review, as 30 px controls;
- the window controls beside them on Windows and Linux.

**Pane headers in Focus:** 26 px and transparent. The focused pane is marked by an accent dot and a brighter label, not by a tint, an edge and the word "focused".

### Native verification of the final build

Evidence: `focus/20`–`33` and `focus/capsule-navigator.mp4` ([index](../../design/review/focus/README.md)).

| Check | Result |
|---|---|
| Placement | The capsule's centre is at x 719.5 in a 1440 px window and on row 24 of the 49 px row: the window's centre and the header's centre line. The same at 760 px. |
| Size | 37 px, plus a 1 px outer edge in Carbon and Graphite. Its width follows its content: 174 px for "relay · 3 panes", 96 px for "api", 472 px for a 50-character title (the cap is 480 px). |
| Four appearances | An elevated surface in Carbon, Graphite, Pitch Black and Light (`20`–`23`). |
| Running cue | While `sleep` runs, the accessible name is "relay, 3 panes, running. Show all tabs" and the dot shows on the icon. The capsule does not move. |
| Long title, narrow window | Whole at 1440 px. At 760 px it is shortened with an ellipsis, and the pane count and chevron are kept (`28`, `29`). |
| Many tabs | With 21 and with 33 tabs, the navigator's list scrolls and the capsule holds its place (`30`, `31`). |
| The navigator from the capsule | It drops from under the capsule, 8 px below it (`24`, `25`, the recording). Escape closes it and the keyboard returns to the terminal. |
| Resizes | One SIGWINCH per pane on entering (68×27 → 95×30, 30×27 → 44×30) and one on leaving. None for two navigator round trips, from the capsule and by ⌘⇧A (`32`, `33`). |
| Motion | With motion on, the navigator's region makes 85% of its change in the first frame and settles over about 9 more (about 160 ms at 56 fps). With Animations off it appears in one frame and goes in one. |
| The keyboard after the navigator closes | With motion on, it returns to the terminal in normal mode and in Focus, after opening from the capsule and by ⌘⇧A. With Animations off it was left nowhere until the fix below, and returns to the terminal after it. |

**A defect found while verifying, fixed here.** With motion off (Animations off, or the OS's reduced motion), closing the Command Center or the Tab Navigator left the keyboard nowhere, in normal mode as well as in Focus. The dialog host drops the palette in the same render that closes it (`useExitPresence`), so the palette's keyboard return (§5, `0a40855`) never ran. The return now also runs as the palette is removed. Focus left in a palette that is open again is never taken from it. Tests in `CommandPalette.test.ts`: the host removing the palette as it closes, and a palette open again.

### Limits

- **The traffic lights stay where macOS puts them.** Their centre is about 8 px above the capsule's centre line, as it is beside the normal header's controls. Moving them is a native window change and was not made.
- **Covered by tests only:**
  - the hover and pressed fills (the driver never moves the pointer);
  - the capsule's keyboard focus ring;
  - compact density (30 px);
  - the Windows and Linux window controls in the row.
- **Reduced motion.** The OS setting was not switched. Animations off goes through the same `data-motion="off"` path, and `windowChrome.test.tsx` covers the OS query that feeds it.
