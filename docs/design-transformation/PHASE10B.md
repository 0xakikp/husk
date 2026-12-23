# Phase 10B · Code review and change management · in progress

Authorised by the continuous development authorization. Scope: [roadmap](ENGINEERING_ROADMAP.md) §4, §5, §5a and §5b, and the 10B items in the Git row of the [capability matrix](CAPABILITY_MATRIX.md). The existing Git tool is evolved, not replaced: there is no second Git client. Evidence: `design/review/phase10b/`.

## 1. Audit

Each roadmap item was checked against the code, not against the matrix alone. Where the matrix was out of date, this table corrects it.

| Roadmap item | What exists | Status |
|---|---|---|
| Selective hunk staging | `git_stage_diff_hunk` (`git_patch.rs`) stages one hunk through a private index; Source Control offers it per hunk | Exists |
| Unified and side-by-side diffs | `GitDiffView` (unified, in Source Control); `DiffDialog` (Monaco diff editor, side by side) | Exists |
| AI commit messages that need review | `assist.ts` drafts a message into the commit box; nothing commits until the person does | Exists |
| PR and CI status | `GitReviewPanel` reads the pull request and its checks through the signed-in `gh`, on request only | Exists (GitHub) |
| Branch and commit graph, file history, blame | `GitGraphPanel`, `GitHistoryDialog`, `blame` in `client.ts` | Exists |
| Conflict resolution | `ConflictReview` shows ours, theirs and base, and *Mark resolved* stages the saved file after an explicit confirmation. The matrix's "read-only" is out of date. Taking one side, aborting a merge and starting a merge or rebase are missing | Partial → take a side and abort done (§5); merges and rebases are still started in the terminal |
| Worktree management | Only detection: a branch checked out in another worktree cannot be switched to. No list, create or remove | Missing → done (§4) |
| Safe checkpoints and selective recovery | None. Undo exists only for AI edits (PHASE10A §18) | Missing → done (§3) |
| Structured AI code review with findings | None: no severity, path, lines or evidence model, and no jump to location | Missing |
| Multiple repositories per workspace | Several project roots (`projectRoots.ts`); Source Control follows the active one | Partial |
| Multi-account GitHub identities | Connections reads the commit identity and transport per folder (`connection_git_identity`), read-only | Partial |

## 2. Git never inherits another repository

Glyph's own Git ran with the whole environment of whatever launched Glyph. `GIT_DIR`, `GIT_WORK_TREE` and `GIT_INDEX_FILE` are set inside Git hooks, `git rebase -x` and `git bisect run`, and some shells export `GIT_DIR` for a dotfiles repository. Launched from such a place, every Git command in Source Control would have read and changed another repository than the folder on screen. The matrix listed this as "not verified".

`shell_run_command` now removes, for Git and the GitHub CLI only, the variables Git treats as belonging to one repository (`git rev-parse --local-env-vars`), plus `GIT_NAMESPACE` and injected configuration (`GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_*`, `GIT_CONFIG_VALUE_*`). Authentication settings such as `GIT_SSH_COMMAND` and `GIT_ASKPASS` are the person's own and are kept. `git_patch.rs` and Connections already removed every `GIT_*` variable.

**Tests** (`shell.rs`):
- Git and gh lose each listed variable and keep the authentication ones; other programs are untouched.
- In a real repository, with `GIT_DIR` and `GIT_WORK_TREE` pointing at a second repository, Git reports the folder it runs in.

## 3. Checkpoints and selective recovery

Undo for AI edits (PHASE10A §18) lasts only as long as the session and covers only what Glyph wrote. A checkpoint covers the whole working tree and stays until it is deleted. It saves tracked changes and untracked files that are not ignored, and puts back only the files the person chooses.

**Where it lives.** A checkpoint is a commit under `refs/glyph/checkpoints/` (`git_checkpoint.rs`). It is built in a private copy of the index, inside an owner-only temporary folder whose path never comes through IPC, so taking one changes nothing the person works with: not the working tree, the index, HEAD, any branch or the stash list. `git gc` keeps it. Pushing branches or tags never sends it; only `git push --mirror` would. It is not a reflog entry, so deleting it leaves the objects for Git's normal pruning. Its author is the neutral "Glyph checkpoint <checkpoint@glyph.invalid>", so it is never mistaken for the person's commit and works where no identity is configured. Every Git call drops all inherited `GIT_*` variables and runs without hooks or fsmonitor, with literal pathspecs.

**When one is taken.**
- By the person: *Checkpoints…* in the Source Control menu, with an optional name.
- Automatically before an AI edit set is applied (`applyPendingEditSet`), labelled "Before AI edits to N files". It is best effort: outside a repository, or when Git refuses, the set still applies, and its own all-or-nothing write and Undo are unchanged. Permission is checked again after the checkpoint, right before the write.
- Automatically before every restore, so a restore can always be undone.
- Automatically before using one side of a conflict, and before aborting a merge, rebase, cherry-pick or revert (§5). Both discard work, so there the checkpoint is required: if it cannot be taken, nothing is changed.

Glyph keeps the 30 newest automatic checkpoints and every one the person took.

**Comparing and restoring.** Choosing a checkpoint compares it with the working tree as it is now: changed, new since and removed since, with binary files marked. Files that can be restored are chosen by default. Nothing is written until the person presses *Restore N files*. Then Glyph:
1. Refuses a path that is outside the repository, names `.git`, holds a control character or is a folder, link or submodule in the checkpoint.
2. Looks at what is in the working tree now, without following links. It refuses if a folder above the path is now a link or a file, or if the path itself is now a folder, link or special file. Git would replace any of those to write the file: it deletes a whole folder that stands where the checkpoint had a file, ignored files in it included, which no checkpoint holds. A test showed exactly that before this check existed.
3. Refuses a file with unsaved changes in an editor.
4. Takes the automatic checkpoint "Before restoring “name”".
5. Writes the chosen files through `git restore --source=<checkpoint> --worktree`, so end-of-line and LFS filters apply as for any checkout. It removes files created since the checkpoint, and only regular files.

A refusal in steps 1–3 writes nothing and takes no checkpoint. Staged changes and branches are never touched. Open editors reload what changed, and the timeline records each checkpoint the person takes and each restore. *Undo restore* restores the same files from the checkpoint taken in step 4.

**Limits.** Taking a checkpoint is refused, with the reason, when untracked files that are not ignored exceed 5,000 files or 256 MB, since each one is copied into the object store. A comparison lists at most 2,000 files, a restore takes at most 2,000 paths, and each Git call times out after 60 seconds.

**Privacy.** An untracked file that is not ignored, such as a `.env` missing from `.gitignore`, is copied into the repository's own object store, as `git stash -u` would do. It never leaves the machine through Glyph. Deleting the checkpoint makes it unreachable.

**Tests.**
- `git_checkpoint.rs` (7, on real repositories):
  - A checkpoint leaves HEAD, status, the index bytes and the stash list unchanged, and holds edits and untracked files but not ignored ones.
  - Works before the first commit.
  - Lists what changed since, restores only the chosen files and leaves the index alone, and its automatic checkpoint undoes the restore.
  - Keeps the newest automatic checkpoints and every manual one.
  - Never replaces a folder or writes through a link, and takes no checkpoint when it refuses.
  - Refuses unknown ids, paths outside the work tree and a file behind a link to an outside folder.
  - During a merge conflict, a checkpoint leaves the conflict in the index and MERGE_HEAD in place, and holds the file with its markers; after `git merge --abort`, that file can be restored from it.
- `checkpoints.test.ts`:
  - Only manual checkpoints are recorded in the timeline.
  - An automatic checkpoint never throws.
  - Editors hear about every restored or removed file.
- `CheckpointsPanel.test.tsx`:
  - Compares before restoring, and blocked files are neither chosen nor choosable.
  - Restores the chosen files, and Undo uses the checkpoint taken before.
  - Refuses over unsaved editor changes.
  - Takes a named checkpoint, and an unnamed one is called "Checkpoint".
  - Delete asks inline first.
  - Shows Git's refusal and escapes control characters in names.
- `pendingEdits.test.ts`:
  - The checkpoint is taken before the write, and permission withdrawn meanwhile writes nothing (this test was mutation-checked).
  - No checkpoint is taken when the set is refused.
- `SourceControlPanel.test.tsx`: the menu opens the panel without writing anything.

**Native verification** (sandbox build, the `relay` fixture: one modified tracked file and four untracked ones; evidence `design/review/phase10b/`)

| Step | Result | Evidence |
|---|---|---|
| Source Control › More Git actions › *Checkpoints…* › *Take checkpoint* | "Checkpoint · 5 changed files" listed. `git status --ignored`, the index bytes and the stash list were byte-identical before and after | — |
| Outside Glyph: edit `src/router.ts`, add `src/cache/notes.md`, delete `native/main.c`; choose the checkpoint | Removed since `native/main.c`, New since `src/cache/notes.md`, Changed `src/router.ts`, all chosen | `01-checkpoint-compare.png` |
| *Restore 3 files* | Every file's checksum and the status matched the checkpoint state. Staged entries were unchanged: the index matched HEAD as before, and only its cached file times were refreshed, by Source Control's own `git status` read | `02-checkpoint-restored.png` |
| *Undo restore* | The edit, the new file and the deletion were back | `03-checkpoint-undo-restore.png` |
| Choose the checkpoint again, *Restore 3 files*; *Delete checkpoint…* › *Delete* | Every file was back to the fixture's original state, and the checkpoint ref was gone. The automatic ones were then removed with `git update-ref -d` to leave the fixture as found | — |

**Defects found and fixed during verification:**
- The file rows put a padded status before the path, so long paths wrapped unevenly. Each row now shows the path first, in monospace, with the status and its consequence beneath, for example "New since · restoring removes it".
- Undoing a restore labelled its checkpoint "Before restoring “Before restoring “Checkpoint””". It is now "Before undoing the restore of “Checkpoint”", and undoing that says "Before restoring" again. The Rust test checks both; this came after the native run.

**Not verified natively:**
- Typing a checkpoint name. The test driver's text went to the focused terminal instead, where it was cleared without being run. The unit test covers naming.
- The automatic checkpoint before an AI edit set. That needs a real provider's edit set (PHASE10A outstanding checks); it is covered by `pendingEdits.test.ts`.

## 4. Worktrees

Until now, Glyph only detected worktrees: a branch checked out in another worktree could not be switched to. *Worktrees…* in the Source Control menu now lists every worktree of the repository, adds one, opens one, and removes or cleans up one. Everything goes through `git worktree` with its own safety, and Glyph never passes `--force` (`src/git/worktrees.ts`, through the environment-isolated `shell_run_command`, §2).

**Listing** reads `git worktree list --porcelain -z`, which needs Git 2.36 or later. An older Git gets a plain message instead of a guess. Each entry shows:
- its folder, branch (or "Detached at" a short commit), and full path;
- what Git reports about it: *Main*, *Shown here*, *Locked* with its reason, *Folder missing* or *Bare*.

An incomplete or malformed list is refused, not partly shown. Attributes from newer Git versions are ignored.

**Adding:**
- The branch is either a new one, starting from the current commit or a chosen local or remote branch, or an existing local branch not checked out anywhere else.
- The folder name is suggested from the branch (`feature/login` → `feature-login`) until the person edits it. It must be a single name of letters, digits, dots, dashes and underscores. It is created beside the main worktree, in `<repository>.worktrees/<name>`, never inside a working tree, and the full path is shown before anything is created.
- Glyph checks the branch name with `git check-ref-format` and refuses:
  - a branch that already exists;
  - a starting branch that changed;
  - a branch checked out elsewhere;
  - a folder already in use.
- Git then runs `git worktree add -b <branch> -- <path> <start>`, or `git worktree add -- <path> <branch>`.

**Opening** starts a new terminal tab in the worktree's folder. Nothing is typed into an existing terminal, and Glyph's workspace follows that terminal as usual.

**Removing:**
- It is offered only for a linked worktree: not the main one, not the one Glyph is showing, not a locked one and not one whose folder is gone.
- It refuses while an editor holds unsaved text inside it.
- Git's own `git worktree remove` refuses a worktree with changes or untracked files. It does delete ignored files with the folder, without `--force` and without asking: a `.env` holding the only copy of a secret went with it in a test. So Glyph first lists the ignored files Git would delete (the first 20, then "and more") and asks.
- The removal goes ahead only if that list is unchanged when the person confirms; otherwise nothing is removed and the list is shown again.
- Git does not check for shells in the folder. If a Glyph terminal is in it, the review says that its shell stays open in the deleted folder, and whether a command is running there. This is a warning, not a refusal. It matches the folder each local shell last reported, so a folder reached through a symlink may not match.
- The branch is always kept.

**Cleaning up** (`git worktree prune`) is offered when worktrees have a missing folder. It forgets only those, and locked ones are kept, as Git does.

**Tests:**
- `worktrees.integration.test.ts` (real Git, isolated fixture):
  - Adds a worktree for a new branch beside the repository, lists it and removes it, keeping the branch.
  - Checks out an existing branch, and refuses one already checked out, a folder in use, an existing branch name and unsafe folder names.
  - Lists the ignored files Git would delete and removes nothing if they changed (mutation-checked); with a fresh review it removes them, as Git does.
  - Refuses the main worktree, the one on screen, one with changes (Git's refusal, the file kept) and a locked one.
  - Cleans up missing worktrees and keeps locked ones.
- `worktrees.test.ts`: parses the porcelain list, including locked, prunable, detached, unborn and bare entries; refuses incomplete and invalid lists; checks location and folder naming.
- `WorktreesPanel.test.tsx`:
  - What is offered per entry.
  - Open dispatches a new terminal at the path.
  - The folder is suggested, and kept once edited.
  - Existing branches exclude ones checked out elsewhere.
  - Removal shows the ignored files and passes on what was shown (mutation-checked).
  - The warning about Glyph terminals in the folder, which leaves the choice to the person (mutation-checked).
  - Clean up, and Git's refusal.
- `registry.statusBar.test.ts`: finds local shells in the folder or below it, running or idle. It skips a sibling folder, a closed session, and a remote shell reporting the same path, including after a remote command resets the remote flag (mutation-checked).
- `SourceControlPanel.test.tsx`: the menu opens the panel without writing anything.

**Native verification** (sandbox build; two linked worktrees made in the `relay` fixture for the run: `review-ui` on a new branch `review/ui`, holding an ignored `.env`, and `gone` on `scratch/gone`, whose folder was then deleted; evidence `design/review/phase10b/`)

| Step | Result | Evidence |
|---|---|---|
| More Git actions › *Worktrees…* | relay: *Main*, *Shown here*, no actions. gone: *Folder missing*, no actions. review-ui: *Open in new terminal* and *Remove…*. *Clean up 1 missing worktree* is offered | `04-worktree-list.png` |
| review-ui › *Open in new terminal* | A new "review-ui" tab opened. Its shell's working folder, read with `lsof`, was the worktree, and the seven existing shells were unchanged. The sidebar followed it to `review/ui` | `05-worktree-terminal.png` |
| On a relay terminal: review-ui › *Remove…* | The review listed `.env` as an ignored file Git deletes, and said a Glyph terminal is in the folder. That terminal was the review-ui tab, restored in the worktree after a rebuild | `06-worktree-remove-review.png` |
| *Remove worktree* | The folder and its `.env` were gone and `review/ui` was kept. relay's status, HEAD and stash list were unchanged. The review-ui tab stayed open, its shell in the deleted folder, as warned | — |
| *Clean up 1 missing worktree* | `git worktree list` showed only relay, and `scratch/gone` was kept | `07-worktree-after-cleanup.png` |
| Cleanup | The review-ui tab was closed, both fixture branches were deleted and the empty `relay.worktrees` folder was removed. relay's files matched the backup taken before §3 | — |

**Defects found and fixed during verification:**
- *New branch* and *Existing branch* were squeezed into narrow two-line columns. The panels' shared input style gave every input except checkboxes, radio buttons included, full width and padding. Radio buttons are now excluded; this panel is the only one with them.
- Long paths broke inside names ("relay.work / trees"). They now wrap after a folder separator first.
- The removal review did not mention Glyph's own terminals in the folder. It now warns, as described above.
- Path and badge text was 10.5px, below the 11px floor for Git panels that `PrecisionGit.styles.test.ts` enforces; the full regression caught it. It is now 11px, and the list, review and cleanup captures were retaken.

**Not verified natively:**
- Adding a worktree from the form. Its text fields need DOM focus, which neither an accessibility action nor a click posted to a window that is not active gives, and the driver never activates the app. The typed text went nowhere. The panel test and the real-Git integration test cover adding.
- The warning's wording when a command is running in that terminal. The panel test covers it.

**Test driver note.** During this run other windows covered the sandbox window entirely. WebKit then treats the page as hidden, so it stopped painting and Source Control stopped refreshing, which is intended. The panel stayed at *Loading repository…* until the window was moved so part of it showed. `sb.sh frame` now takes a position for that, and `sb.sh scroll` scrolls a named control into view; neither activates the app.

## 5. Conflict actions: use one side, abort the operation

The conflict review compared ours, theirs and base, but resolving still meant editing the file by hand or leaving Glyph, and a merge or rebase could only be abandoned in the terminal. Source Control now names the stopped operation, can use one side for a file, and can abort the operation. Merges and rebases are still started in the terminal; Glyph helps finish or back out of one. Everything is in `src/git/conflicts.ts`, through the environment-isolated `shell_run_command` (§2).

**Which operation stopped.** When the repository has conflicts, Glyph reads what `git status` itself reads. It checks the rebase state folders `rebase-merge` and `rebase-apply` first, because a rebase that stops on a merge also writes MERGE_HEAD and only `git rebase --abort` ends it. Then it checks MERGE_HEAD, CHERRY_PICK_HEAD and REVERT_HEAD. A `rebase-apply` folder holding `applying` is `git am`, which Glyph names and leaves to the terminal. Conflicts from applying a stash have no operation and nothing to abort, so nothing is offered. The check repeats with each refresh while there are conflicts, and never runs otherwise.

**Using one side** (*Use ours for this file*, *Use theirs for this file*, under that side's preview):
- It runs `git checkout --ours` or `--theirs` for the file, which writes it as Git would: filters, line endings and the executable bit included.
- The index keeps the conflict. *Mark resolved* stays the person's step, and the earlier "I reviewed" confirmation is cleared.
- It is refused unless the file still has that side as the regular-file blob that was shown. Without a conflict, `git checkout --ours` would quietly put back the staged version and discard later edits.
- It is refused while the editor holds unsaved text for the file.
- A checkpoint of the working tree is taken first, so the file as it was, markers and hand edits included, can be restored.
- A side that deleted the file offers no button. The review says to delete the working file and mark it resolved; *Mark resolved*'s `git add --all` then records the deletion.
- The review says what "ours" and "theirs" mean for the operation. In a rebase they are swapped: "ours" is the branch being rebased onto, and "theirs" is the commit being replayed.

**Aborting** (*Abort merge…*, and likewise for rebase, cherry-pick and revert):
- The confirmation says what happens: Git returns the branch and files to how they were before the operation started, and the resolutions so far are discarded.
- On *Abort merge*, Glyph rechecks the repository and branch, refuses while an editor holds unsaved text in the repository, and reads the operation again. It never aborts an operation other than the one the person saw.
- It then takes a checkpoint and runs `git merge --abort`, or the matching `--abort`.

**Tests:**
- `conflicts.integration.test.ts` (real Git, isolated fixture):
  - A stopped merge is named. *Use theirs* writes theirs after the checkpoint (which saw the marked file) and keeps all three index entries. It is refused for a blob other than the one shown (mutation-checked), changes nothing when the checkpoint fails, and never touches a file whose conflict was resolved and then edited.
  - Aborting refuses a different operation and a failed checkpoint (mutation-checked), then aborts the merge back to HEAD.
  - A rebase is named, and its sides read as the swap above; aborting returns the branch to its tip.
  - Cherry-picks and reverts are named and aborted.
  - `git am` is named but not aborted (mutation-checked); a stash conflict has no operation.
  - A side that deleted the file is taken by deleting the working file and marking it resolved, through *Mark resolved*'s own staging call.
- `ConflictReview.test.tsx`:
  - Using a side calls the action with the shown blob, reports the result only once it worked, and clears the confirmation.
  - Unsaved text, an action that did not finish, and a deleted side are refused.
  - The rebase explanation is shown.
  - The abort bar asks before aborting, and a patch series is left to the terminal.
- `SourceControlPanel.test.tsx`:
  - The operation is read only when there are conflicts.
  - An abort goes through the confirmation and the repository recheck, and is refused while editor text is unsaved (mutation-checked).
  - Using a side keeps the review open for *Mark resolved*, which ordering in `runAction` now allows (mutation-checked). A failed attempt is reported and claims nothing.
- `git_checkpoint.rs`: a checkpoint during a merge conflict (§3).

**Native verification** (sandbox build; a linked worktree `conflict-lab` made in the `relay` fixture for the run, on a new branch `lab/ours`, with `lab/theirs` changing the same line of `merge-lab.txt`; evidence `design/review/phase10b/`)

| Step | Result | Evidence |
|---|---|---|
| `git merge lab/theirs` in the terminal stops on the conflict | Source Control names it, "A merge stopped on these conflicts.", with *Abort merge…* and the conflicted file | `08-conflict-merge-stopped.png` |
| *Review 1 conflict* › *Side 3 · theirs* | Theirs is shown, with *Use theirs for this file* and what it does | `09-conflict-review-theirs.png` |
| *Use theirs for this file* | The working file became theirs. `git ls-files -u` still listed all three stages, and MERGE_HEAD was kept. A checkpoint "Before using theirs for merge-lab.txt" held the file as it was, conflict markers included. The review said what changed, and *Mark resolved* stayed disabled until its confirmation is checked (clearing a checked confirmation is covered by `ConflictReview.test.tsx`) | `10-conflict-used-theirs.png` |
| *Abort merge…* | The confirmation says what aborting does. Nothing changed before it was confirmed: MERGE_HEAD and the three stages were still there | `11-conflict-abort-confirm.png` |
| *Abort merge* | MERGE_HEAD was gone, HEAD unchanged, the file was ours again and the tree clean. A checkpoint "Before aborting the merge" held the file as it was: theirs after *Use theirs*, the marked file otherwise | — |
| `git rebase lab/ours` on `lab/theirs` stops; *Refresh Git* | "Detached HEAD", "A rebase stopped on these conflicts." and *Abort rebase…*. The review explains the swapped sides | `12-conflict-rebase-stopped.png`, `13-conflict-rebase-sides.png` |
| *Abort rebase* | `lab/theirs` was checked out again at its own tip, the `rebase-merge` folder was gone, and a "Before aborting the rebase" checkpoint was taken | — |
| Cleanup | The conflict-lab tab was closed, the worktree removed, both branches and every checkpoint ref deleted, and `relay.worktrees` removed. relay's refs, `git status --porcelain` and files matched the state before the run | — |

Every step was run again on the final build, except the rebase review (`13`), which shows only the review panel; neither fix below changed it.

**Defects found and fixed during verification:**
- When *Abort merge…* wrapped to a second line, it began with a space, and the button's padding indented it further. The line is now a flex row: the button wraps as a unit and lines up with the sentence above.
- With one conflict, the panel said "1 conflicts" and "Review 1 conflicts". It now uses the singular.

**Not verified natively:**
- The refusal while an editor holds unsaved text. The driver cannot type into the editor without activating the app (§4). The panel and review tests cover it.
- Aborting a cherry-pick or a revert, `git am`, a stash conflict and a side that deleted the file were not run in the app. The real-Git integration test covers each.

**Test driver note.** The focus guard in `sb.sh` treated an app without a bundle id as an evidence app. During this run the operator was in such an app, a development build started from a terminal. Each driver call then handed focus to the operator's last bundled app, taking it from the app they were using. The guard's hand-back message on every call showed it. The guard now acts only when the evidence app itself is in front, and remembers an unbundled app by its process id so a real hand-back returns to it.
