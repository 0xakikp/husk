# Tab management and overflow · in progress

Recorded in the [roadmap](ENGINEERING_ROADMAP.md) ("Tab management and overflow") from the operator's brief of 2026-12-23, with a second brief the same day on relaxed adaptive sizing. It is built after the remaining 10B items and before 10C, sizing first. Evidence: `design/review/tabs/`. Phase 12's Astra audit covers it.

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

**Observed for the next step:** at 10 or more tabs nothing says how many tabs are hidden, or on which side. The strip's edge can show a blank sliver of a tab that has scrolled off.

**Still open in this item:**
- Overflow signposting and an entry point in the bar.
- The Tab Navigator in the Command Center, with recent-tab order.
- ⌘1–9 in visual order.
- Running and unsaved indicators. CORE marks a running terminal with a small ● and an unsaved file with •.
- Editor tabs forgotten after visiting a folder. This was seen during PHASE10B §8's verification, and again in §9's. Editor tabs are remembered per workspace (Phase 08B continuation) and reopened only for the folder Glyph starts in. If Glyph starts in another folder and a terminal then changes to the first one, that folder is recorded with no open files, and its tabs are lost. Workspace isolation, which this item must keep, should not forget them.
