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

**Found for the tab work** (not yet changed): every tab's close button is named "Close tab" for assistive technology, without the tab's name.
