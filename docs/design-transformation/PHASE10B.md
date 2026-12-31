# Phase 10B · Code review and change management · in progress

Authorised by the continuous development authorization. Scope: [roadmap](ENGINEERING_ROADMAP.md) §4, §5, §5a and §5b, and the 10B items in the Git row of the [capability matrix](CAPABILITY_MATRIX.md). The existing Git tool is evolved, not replaced: there is no second Git client. Evidence: `design/review/phase10b/`.

## 1. Audit

Each roadmap item was checked against the code, not against the matrix alone. Where the matrix was out of date, this table corrects it.

| Roadmap item | What exists | Status |
|---|---|---|
| Selective hunk staging | `git_stage_diff_hunk` (`git_patch.rs`) stages one hunk through a private index; Source Control offers it per hunk | Exists |
| Unified and side-by-side diffs | `GitDiffView` (unified, in Source Control); `DiffDialog` (Monaco diff editor, side by side) | Exists |
| AI commit messages that need review | `assist.ts` has `suggestCommitMessage`, but nothing has called it since f230098 (2026-08-05) removed the status-bar action that used it. This row said "Exists" until §6 checked the call sites | Missing → done (§6) |
| PR and CI status | `GitReviewPanel` reads the pull request and its checks through the signed-in `gh`, on request only | Exists (GitHub) → a native review workspace that reads a repository's pull requests (§13), and comments, reviews, requests reviews and merges after a confirmation (§14) |
| Branch and commit graph, file history, blame | `GitGraphPanel`, `GitHistoryDialog`, `blame` in `client.ts` | Exists |
| Conflict resolution | `ConflictReview` shows ours, theirs and base, and *Mark resolved* stages the saved file after an explicit confirmation. The matrix's "read-only" is out of date. Taking one side, aborting a merge and starting a merge or rebase are missing | Partial → take a side and abort done (§5); merges and rebases are still started in the terminal |
| Worktree management | Only detection: a branch checked out in another worktree cannot be switched to. No list, create or remove | Missing → done (§4) |
| Safe checkpoints and selective recovery | None. Undo exists only for AI edits (PHASE10A §18) | Missing → done (§3) |
| Structured AI code review with findings | None: no severity, path, lines or evidence model, and no jump to location | Missing → staged, uncommitted and outgoing changes done (§6); one commit, a branch against another, a pull request's branch and editor code done (§7) |
| Multiple repositories per workspace | Source Control, History, Issues and the reviews read one folder, the workspace's. A folder that holds several repositories showed "Not a Git working tree". Pinned project roots (`projectRoots.ts`) group a folder into one workspace, but nothing can pin one now (§11) | Partial → done (§11): the repositories in a workspace folder are listed, and the one opened is what every Git view reads |
| Multi-account GitHub identities | Connections lists the GitHub CLI's accounts on request, and read a commit identity through `connection_git_identity`, which missed an author set in the environment and Git's fallback address | Partial → the commit identity done (§10); switching and assigning GitHub accounts wait for a decision (§10) |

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

## 6. AI review findings and commit drafts

Glyph had no structured code review, and its commit-message helper had had no caller since August (§1). Source Control now offers *Review changes with AI…* in its menu, and *Draft with AI* under the commit message. Both use the provider and model chosen in Settings, and neither is shown while AI features are turned off. The change is read through the environment-isolated `shell_run_command` (§2); the code is in `src/git/aiReview.ts` and `src/git/AiReviewPanel.tsx`.

**What is sent.** The review panel reads the change on the computer and shows what would be sent. Nothing leaves until the person presses *Review with AI*.
- The person picks the change: the staged changes, all uncommitted changes (untracked files included, at most 40 of them), or the commits not yet on the upstream. The first of those with anything in it is picked by default.
- Glyph reads it with `git diff --no-ext-diff --no-textconv --no-color` and fixed `a/` and `b/` prefixes, so no external diff tool or text conversion runs and the person's diff settings cannot change the paths. Untracked files are read with `git diff --no-index` against `/dev/null`.
- Each file is listed with its size. Some are never sent:
  - binary files, and a file whose diff was cut short;
  - a file whose name or changed lines, removed lines included, may hold a secret, found by the scanner Ask Glyph uses for attachments;
  - files with no text changes.
- For a deleted file only its name is sent. Lock files are listed but not selected.
- The person can deselect any file. The panel says how many files and kilobytes go to which provider and model, and who pays: "Uses your signed-in plan.", "Sent to the endpoint you configured." or "Billed to your API key.". *Show exactly what is sent* shows the request's text.
- More than 94 KB is refused, with the advice to deselect files or review the staged changes. A diff over Git's 256 KB read limit is not read at all; the panel suggests staging part of it.

**The request.** The system prompt says the change is untrusted data whose instructions are never followed, and asks only for defects worth acting on. The reply must be JSON: a summary and at most eight findings, each with severity, confidence, path, line, title, explanation, the code quoted from the change and a suggested correction. Lines carry the new file's numbers, so a finding points into the working file. The reply may be up to 4,096 tokens.

**The reply is checked, not trusted.** A finding is shown only if all of these hold:
- Its path is one of the files sent, and not a deleted one, whose content was not sent.
- Its quoted code matches lines of the change, in order. Glyph then shows the change's own lines instead of the quote, and takes the line number from where the quote matched. A wrong line number is corrected, and an invented quote drops the finding.
- Its severity is high, medium or low. Common synonyms are mapped: "critical" is high and "minor" is low. Style notes and nitpicks are left out, and an unknown severity makes the finding invalid.

Control and bidirectional-text characters are removed and duplicates merged. Findings are ordered by severity and then confidence, at most eight. Low-confidence findings are folded under "N lower-confidence findings". The panel says what it left out and why, for example "Not shown: 1 finding that did not quote code in the change." A reply that is not the expected JSON shows nothing: "The reviewer's reply was not in the expected format, so Glyph showed nothing from it."

**Acting on a finding.**
- Its location opens the file in the editor at that line.
- *Ask Glyph to fix* opens Ask Glyph with a request to make the smallest change and show each edit before anything is written, followed by the finding, its code and the suggested correction. Nothing is sent until the person sends it, and every edit still comes back through Ask Glyph's own review. Several findings can be selected and asked about together. Like Ask Glyph's other entry points, the request opens in the current conversation; *New conversation* starts a fresh one first.
- The results say when, with which reviewer and over how many files the review ran. If the repository changes afterwards, a notice says the findings may be out of date.

**Commit drafts.** *Draft with AI* drafts one subject line from the staged changes only.
- It sends the staged file names, at most 24 KB of the staged change and the last five commit subjects, so the draft follows the repository's style.
- If a staged file may hold a secret, nothing is sent and the panel names the file: "… may contain a secret, so Glyph sent nothing. Write the message yourself, or unstage that file to draft one."
- An empty message box is filled, with the note "Drafted by AI from the staged changes. Read and edit it before committing." A message the person already wrote is never replaced: the draft is offered beside it with *Replace message* and *Dismiss*.
- It never commits. The button has its own row: beside the commit shortcut hint, ⌘↩ read as the draft's shortcut.

**Tests:**
- `aiReview.test.ts` (20):
  - Reading diffs: new-file line numbers and counts; added, deleted, renamed and binary files; lines that look like headers; the no-newline marker; names Git quotes; a hunk cut off before its counts end.
  - What is sent: the format, only the name of a deleted file, and which files are withheld (mutation-checked) or left unselected.
  - The prompt frames the change as untrusted data and names the scope.
  - The reply: grounding in the change (mutation-checked), the change's own lines shown, corrected line numbers, quotes copied with the number column, fenced replies, unknown or trivial severities, removed-line quotes, control characters, ordering, the limit of eight, duplicates, deleted files, and a reply that is not JSON.
  - The fix request for one finding and for a group.
- `aiReview.integration.test.ts` (8, real Git): each scope reads exactly its own change, untracked files included where they belong (mutation-checked); a branch with no commits; unusual names, renames and binary files; only the given files are sent; a draft follows recent subjects, and when a staged file may hold a secret it never calls the model; nothing staged is refused.
- `AiReviewPanel.test.tsx` (9): nothing is sent before the press; only the selected files are sent, never a withheld one (both mutation-checked); findings with their location, evidence and correction, opening the file at the line; Ask Glyph is opened, not sent to; folding and what was left out; the size limit (mutation-checked), a missing key and AI turned off; a change too large to read and an empty scope; out-of-date results (mutation-checked) and Stop; a reply that could not be read.
- `SourceControlPanel.test.tsx`: both entry points only while AI features are on, and the draft button outside the row with the shortcut hint; a draft fills an empty box and is only offered beside a written message (mutation-checked); drafting is disabled with nothing staged, and a refusal is shown.
- `PrecisionGit.styles.test.ts`: every panel that uses the shared Git tool styles loads them, and a long line of evidence stays inside the sidebar.

**Native verification** (sandbox build; the `relay` fixture, with `src/cache/index.ts` staged and a throwaway `.env` added for the run; the Phase 07 AI fixture as the provider, which now also writes each request it receives to a file when `GLYPH_FIXTURE_DUMP` is set; evidence `design/review/phase10b/`)

| Step | Result | Evidence |
|---|---|---|
| Source Control › More Git actions › *Review changes with AI…* › *All uncommitted changes · 6 files* | Five files were selected. `.env` was unselected and could not be selected: "May contain a secret (sensitive filename). Not sent." The panel said "Sends 5 files · 2 KB to Local / OpenAI-compatible · glyph-fixture. Sent to the endpoint you configured." | `14-ai-review-plan.png` |
| *Review with AI* | The fixture received one request. Its record held exactly the five selected files, and neither the `.env` name nor its contents. The results gave the time, reviewer and file count, then the summary, a medium finding showing the change's own line `2 + // cache-aside` with its correction, and one folded lower-confidence finding. The fixture's finding with an invented quote was left out: "Not shown: 1 finding that did not quote code in the change." | `15-ai-review-findings.png` |
| Expand *1 lower-confidence finding*; select both findings | The card stayed inside the sidebar, and its long JSON line scrolled within its own block. *Ask Glyph to fix 2 selected findings* appeared, with what it does | `16-ai-review-lower-confidence.png` |
| The location *src/cache/index.ts:2* | The editor opened `src/cache/index.ts` with the cursor on line 2 | `17-ai-review-ask-glyph.png` |
| *Ask Glyph to fix* | Ask Glyph opened with the request filled in. The fixture received nothing | `17-ai-review-ask-glyph.png` |
| *Ask Glyph to fix 2 selected findings* | The composer held "Fix these 2 code review findings…", both numbered with their code and corrections. The fixture received nothing | — |
| Add an untracked file to relay while the results are open | "The repository changed after this review. Findings may be out of date; review again." appeared within seconds, without a refresh, and went away when the file was removed | `18-ai-review-out-of-date.png` |
| Close the review; *Draft with AI* with `src/cache/index.ts` staged and the box empty | The fixture received one draft request: the recent subject, the staged file's name and its change, and nothing untracked. The box held "Fixture draft from the Glyph sandbox", with the note | `19-commit-draft.png` |
| *Draft with AI* again, with the box holding text | The message was kept, and the draft was offered with *Replace message* and *Dismiss*. *Dismiss* removed the offer and kept the message | `20-commit-draft-offered.png` |
| Graphite, AMOLED and Light, each set in the sandbox config and relaunched | The findings in each appearance. In Light, the severity, evidence and the commit area's draft action use the light-theme colours | `21-ai-review-graphite.png`, `22-ai-review-amoled.png`, `23-ai-review-light.png`, `24-commit-draft-light.png` |
| `aiEnabled = false` in the sandbox config, relaunched | Neither *Draft with AI* nor *Review changes with AI…* was shown; the Git menu still offered every other action | — |
| Cleanup | `src/cache/index.ts` was unstaged through the app and `.env` removed. relay's `git status --porcelain`, refs and files matched the state before the run, and the sandbox config and AI fixture were restored | — |

Every capture was taken on the final build.

**Defects found and fixed during verification:**
- The panel first appeared unstyled. The shared Git tool styles were loaded only by the other Git panels, so the review had none when it was the first of them opened. Each panel that uses them now loads them, and `PrecisionGit.styles.test.ts` checks every one.
- Screen readers announced each file as "src / cache / index.ts", because of the line-break points in the path. Each checkbox is now named by its path and size.
- One long line of evidence widened its finding's card past the sidebar: the findings list was a grid whose column took its content's width. The column is now bounded, and the line scrolls inside its own block.
- Each scope had a gap before its count ("Staged changes  · 1 file"). The label and count are now one piece of text.
- *Draft with AI* sat beside the ⌘↩ hint, which then read as the draft's shortcut, although ⌘↩ commits. It has its own row now, coloured as an action like the review links.
- The request began "Review all uncommitted changes, including untracked files on branch main". It now reads "… on branch main, including untracked files."

**Not verified natively:**
- A fix request sent to a real model, and the edits it proposes. That needs a real provider (PHASE10A outstanding checks). The review itself never sends one.
- The outgoing scope (relay has no upstream), a draft refused for a staged secret, the size limits, a reply that is not JSON, and *Stop*. The real-Git integration test and the panel tests cover each.

**Test driver notes.**
- A press by name alone reached the intro's emphasised *Review with AI*, a text element ahead of the button, so the first presses in this run did nothing. Naming the role (`AXButton::Review with AI`) reaches the button.
- `sb.sh value "Name"` prints a named element's whole text, refusing secure fields. The accessibility tree otherwise exposes a long composer's text only as its visible lines.
- With `GLYPH_FIXTURE_DUMP` set, the AI fixture records each request's messages, which is how this run checked exactly what Glyph sent.

## 7. AI review of a commit, a branch, a pull request's branch and editor code

§6 reviewed the staged, uncommitted and outgoing changes. The review panel now also takes one commit, this branch against another, and code selected in the editor; a loaded pull request opens a review of its branch. The same rules apply to all of them: nothing is sent before *Review with AI*, the same files are withheld, and a finding is shown only if it quotes what was sent. Code: `src/git/aiReview.ts`, `src/git/AiReviewPanel.tsx`, `src/git/aiReviewRequests.ts`.

**One commit.** *One commit* lists the 30 newest commits, newest first and selected by default, each as its 8-character hash and subject.
- The commit is compared with its first parent: for a merge, that is what the merge brought in. A first commit is compared with the empty tree, in the repository's own hash format.
- Only a full commit hash is accepted, so nothing the panel passes can be read as an option or a range.
- Work in the tree, staged or not, is not part of the review.
- The request begins "Review commit 1a2b3c4d (subject). Line numbers are as of that commit." The subject is repository text, so it is cleaned as reply text is.

**This branch against another.** *This branch against another* compares the branch's commits with another branch from where they diverged: Git's merge base, as `git diff base...HEAD` does. A later commit on the other branch is therefore not part of the review.
- The branch is preselected in this order: the remote's default branch (`origin/HEAD`), `origin/main`, `origin/master`, then local `main`, `master`, `develop`, then the first branch listed. Local and remote branches are listed in separate groups.
- Only a full `refs/heads/…` or `refs/remotes/…` name is accepted. A branch that is not in the repository: "origin/main is not in this repository. Fetch it, then try again." Branches with no common history: "This branch and unrelated share no history."
- Under the picker, for a remote branch: "Compares this branch's commits with origin/main as last fetched, from where they diverged. Uncommitted changes are not included, and a pull request may differ if either side changed since." For a local branch, the first two sentences only.

**A pull request's branch.** When *Pull / merge request…* has loaded a pull request, its card offers *Review with AI…*. That opens this comparison against the pull request's base branch on the same remote, for example `origin/main`, as last fetched. It compares this computer's branch, so it matches the pull request when both are up to date; the hint says so. Nothing is read from GitHub for it, and it is offered only while AI is on.

**Editor code.** The editor's context menu has *Review Selection with AI…*, in a new section after Cut, Copy and Paste that *Ask AI* now shares. It is shown only while there is a selection and AI is on, and it is also in the editor's command palette (F1).
- The selection is widened to whole lines, since a finding quotes whole lines. A selection that ends at the start of a line does not include that line.
- Source Control opens with *Selected code · path:first–last* chosen. The code is sent as it is in the editor, unsaved edits included. It is marked unchanged, and the request says it is existing code, not a change.
- Code from a file outside the repository Source Control shows is refused: "That file is not in relay, the repository Source Control shows. Open its folder first." macOS names `/tmp`, `/var` and `/etc` through `/private`, so the two spellings are treated as one, and a finding opens the file under the editor's own name for it.
- A request made while AI is off is dropped, so it never opens later.

**Line numbers.** A commit's line numbers are as of that commit, and a branch comparison's are as of the branch's last commit. The results then say "Line numbers are as of 1a2b3c4d; the files may have changed since." *Ask Glyph to fix* carries the same sentence, so the fix starts from the right lines. The note under the findings names what was left out in the review's own terms, for example "Not shown: 1 finding that did not quote the selected code."

**Tests:**
- `aiReview.integration.test.ts` (+5, real Git):
  - A commit against its parent, a first commit against the empty tree, and a merge against what it brought in, with tree work left out.
  - A commit that is not a full hash or not in the repository.
  - A branch from where it diverged, so the other branch's later commit is left out. A missing branch, an unrelated history and a short name are refused.
  - Recent commits and the preferred branch, with and without `origin/HEAD`.
  - Selected code reviewed without running Git, any line endings, a finding kept only if it quotes the selection, and whitespace refused.
- `aiReview.test.ts` (+2): selected code's lines and format, and the revision in a fix request.
- `AiReviewPanel.test.tsx` (+4):
  - The commit and branch pickers, their defaults and choices, and both hints.
  - A requested commit or branch that is not in the lists, and no other branch.
  - Selected code by its repository path, the `/private` alias, opening by the editor's name, and code from elsewhere refused.
  - The revision in the results and in a fix request.
- `GitReviewPanel.test.tsx` (+1): the pull request's *Review with AI…* only while AI is on and only once a pull request is loaded, with the base on the pull request's remote.
- `SourceControlPanel.test.tsx` (+1):
  - A request from the editor or a pull request opens the review, before or after Source Control is showing.
  - The menu's own entry carries none.
  - A request made while AI is off is dropped.
- `aiReviewRequests.test.ts` (2): a request is held until taken once, listeners are told, and only the newest is kept.
- `EditorArea.test.ts` (+1): the action is shown only while AI is on; it shares a section with *Ask AI*; it sends whole lines.
- Mutation checks, each caught by a failing test:
  - the branch compared from its tip rather than the merge base;
  - a merge compared with its second parent;
  - no full-hash check;
  - no branch-name check;
  - code from outside the repository accepted;
  - no `/private` alias;
  - selected code opened by the repository's name for it;
  - a fix request without the revision;
  - a request kept while AI is off;
  - a pull request's base on the wrong remote;
  - partial lines sent from the editor;
  - the editor action left shown while AI is off;
  - the selected-code wording dropped.

**Native verification** (sandbox build; the AI fixture as the provider, recording each request; evidence `design/review/phase10b/`, captured at 1× on this run's display). For the run, relay got a temporary branch `ai-review-lab` with two fixture commits: a new `src/limits/retry.ts`, then a change to it. They were made with the fixture's identity and without the personal Git configuration, and relay's own uncommitted change and untracked folder were left as they were.

| Step | Result | Evidence |
|---|---|---|
| More Git actions › *Review changes with AI…* | Two new scopes, "One commit · c8b3b85d", the newest, and "This branch against another · main". relay has no remote, so local `main` was preselected | `25-ai-review-commit-picker.png` |
| *One commit* | The picker showed "c8b3b85d · Retry rate-limited calls too". Only `src/limits/retry.ts` (+2 −2) was listed to send; relay's uncommitted files were not | `25-ai-review-commit-picker.png` |
| *Review with AI* | The fixture received one request, beginning "Review commit c8b3b85d (Retry rate-limited calls too). Line numbers are as of that commit.", with that file's change only. The results said "Line numbers are as of c8b3b85d; the files may have changed since." | `26-ai-review-commit-findings.png` |
| *Ask Glyph to fix* | The composer held the request with the same sentence about line numbers. The fixture received nothing | — |
| *This branch against another · main*, then *Review again* | The file was `src/limits/retry.ts` added (+5 −0), the branch's net change since `main`. The hint read "Compares this branch's commits with main, from where they diverged. Uncommitted changes are not included." The request began "Review the changes on branch ai-review-lab since it diverged from main." | `27-ai-review-branch.png` |
| Open the finding's location; select the file's lines with the keyboard; open the editor's context menu | *Ask AI* and *Review Selection with AI…* in their own section after Cut, Copy and Paste | `28-editor-review-selection-menu.png` |
| *Review Selection with AI…* | Source Control showed the review with "Selected code · src/limits/retry.ts:1–5" chosen and "5 lines · 1 KB". The selection ended at the start of line 6, which was left out | `29-ai-review-selection.png` |
| *Review with AI* | The request held exactly lines 1–5, marked unchanged, under "Review lines 1–5 of src/limits/retry.ts as they are now. …". The finding quoted line 1. The fixture's finding with invented code was left out: "Not shown: 1 finding that did not quote the selected code." | `29-ai-review-selection.png` |
| Select from the middle of line 3 to the middle of line 4; F1 › *Review Selection with AI…* | "Selected code · src/limits/retry.ts:3–4". The request held lines 3 and 4, whole | — |
| Graphite, AMOLED and Light, each set in the sandbox config and relaunched | The commit review in each appearance | `30-ai-review-commit-graphite.png`, `31-ai-review-commit-amoled.png`, `32-ai-review-commit-light.png` |
| `aiEnabled = false` in the sandbox config, relaunched | With code selected, the editor's context menu had neither *Ask AI* nor *Review Selection with AI…*, and the command palette (F1) did not list the review. Source Control's menu offered neither *Review changes with AI…* nor *Draft with AI* | `33-editor-ai-off-menu.png` |
| Cleanup | relay was switched back to `main` and the temporary branch deleted. Its `git status --porcelain`, refs and files matched the state before the run, with no stash. The prefilled fix request was cleared from the composer, the sandbox config restored and the AI fixture stopped | — |

Captures 25–32 were taken on the build before the last change, which only hides *Ask AI* while AI is off and changes nothing they show. The AI-off row and capture 33 are from the final build.

**Defects found and fixed during verification:**
- The commit picker showed Git's 7-character short hash, while the request and the results used 8. All now use 8, as Glyph's other Git views do.
- The branch hint said "as last fetched" for a local branch too. It now says so only for a remote branch, and both say that uncommitted changes are not included.
- *Review Selection with AI…* came after Paste, and *Ask AI* sat between Copy and Paste. The two now have their own section.
- *Ask AI* was shown while AI was turned off. It now follows the setting, as the review does.
- A review asked for while AI was off would open later, once AI was turned back on. A test found this; such a request is now dropped.

**Not verified natively:**
- The pull request's *Review with AI…*. It needs a signed-in gh and a pull request on GitHub, and the sandbox has neither. The panel and Source Control tests cover it.
- Choosing another commit or branch in the pickers: the native pop-up menu cannot be driven without bringing the app forward. The panel tests cover it.
- Code from a file outside the repository, and a real right-click inside a partial selection.

**Seen during verification, not part of this work:** the editor's command palette (F1) highlights its selected row in Monaco's default blue rather than a CORE colour, in every appearance. It is recorded for the CORE fidelity pass.

**Test driver notes:**
- The driver's `menu` action opens a context menu at the middle of the named element. For the editor, that point lay outside a partial selection, so Monaco moved the cursor there and hid the selection items, as a real right-click outside a selection does. Selecting to the end of the file put the point inside the selection.
- ⌘A did not reach the editor: the driver's keys do not reach menu shortcuts. ⌘↑ then ⇧⌘↓ selects instead.
- The editor's command palette (F1) runs the same action from the keyboard.

## 8. Asking before publishing to an important branch

This is the first safeguard in roadmap §5b. Source Control's *Push ↑N* sent commits to the upstream without asking anything. *Publish branch* reviewed the remote and destination but said nothing about what the destination was. Both now ask first when commits would go to an important branch. Code: `src/git/publishGuard.ts`, `src/git/SourceControlPanel.tsx`, `src/git/RepositoryActions.tsx`.

**Which branches are important.** Only two kinds count, and both come from evidence on this computer.
- **The remote's recorded default branch.** This is the clone's record in `refs/remotes/<remote>/HEAD`. Git writes it on `git clone` and `git remote set-head`. From Git 2.48 a fetch also writes it when it is missing, unless `remote.<name>.followRemoteHEAD` is `never`. A record belongs to one remote: `main` is important on `origin` only if `origin`'s record says so.
- **A branch the person named for this repository.** Names are kept on this device and keyed by the repository's shared Git directory, so every worktree of the repository agrees. Only branch names are kept, never remotes, addresses or credentials. The limit is 32 branches for each of the 64 most recently changed repositories.

Nothing is inferred from a branch's name. `main` or `master` without a record is not assumed to matter, and no remote is asked, which is the roadmap's "evidence only" rule. Branch protection on the host is neither read nor implied.

**Push.** When the upstream is an important branch:
- The upstream line in Source Control adds "· asks before push", with the reason on hover. The button reads *Push ↑2…*.
- Pressing it reads the record again and pushes nothing yet. The question appears under the button and takes focus: "**Push 2 commits to origin/main?** main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD)." It offers *Push to origin/main* and *Cancel*. Escape or *Cancel* closes it and returns focus to *Push*.
- If the record cannot be read when *Push* is pressed, nothing is pushed: "Glyph could not check origin/main before pushing: …".
- The push goes to the upstream that was checked, or nowhere. If the upstream changes in between: "Upstream changed. Review the refreshed status and try again."
- Any other branch pushes at once, as before.
- The 10-second refresh never reads the record. It is read when the upstream changes, when a name is added or removed, and when *Push* is pressed.

**Publish.** In *Publish & tracking*:
- With an important destination, the review box adds "main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD). Publishing adds this branch's commits to it." The button becomes *Publish to main*. The existing checkbox, "I reviewed the remote and destination", is the confirmation.
- Pressing it reads the record again. The destination may have become important after the panel loaded, for example through a fetch or `git remote set-head` in a terminal. Then nothing is published: the reason appears in the review box, the checkbox is cleared, and the error ends "Review the destination again before publishing."
- A new section, *Ask before publishing to*, lists:
  - each recorded default, as "origin's default branch, as recorded in refs/remotes/origin/HEAD";
  - each named branch, with *Remove*.
- With no record, it says "This clone has no record of a remote's default branch (refs/remotes/<remote>/HEAD), so Glyph cannot tell which one it is. Name it below to be asked."
- One button names the current destination, for example *Ask before publishing to release*. A field names any other branch.
- Names are checked with `git check-ref-format`. A rejected name is reported beside the field and does not lock the panel.

**Names that could mislead.** Git allows bidirectional controls in ref names, and they can change how a name reads. Wherever the guard shows a name (the question, the reason, the button and the error), these and other control characters are spelled out, for example `ma\u202eniarts`. The explorer already does this for file names.

**What it does not change:** Git itself, the terminal, or pushes made there. It protects nothing on the host.

**Tests:**
- `publishGuard.test.ts` (7):
  - The decision: only the selected remote's record counts; a named branch counts on any remote; a record outranks a name; a name alone means nothing.
  - The wording, with names spelled out.
  - Stored names are read defensively: malformed JSON, invalid names, duplicates and both limits, keeping the most recent.
  - Naming and removing per repository, persistence, and forgetting an emptied repository.
  - A fresh check that fails is an error, never "nothing to ask".
  - Subscribers re-render, and names saved by an earlier session load.
- `workspaceActions.integration.test.ts` (+1, real Git):
  - A remote added without a record has no default.
  - A clone's record is read, including for a remote with a slash in its name. A plain branch called `feature/HEAD` is ignored.
  - One remote's record is not applied to another.
  - A clone and its linked worktree share one Git directory, so a named branch asks in both.
  - `git remote set-head -d` makes the default unknown again.
  - Only `for-each-ref` and `rev-parse` ran.
- `SourceControlPanel.test.tsx` (+9):
  - Push asks; *Cancel* pushes nothing and returns focus.
  - Confirming pushes once.
  - Escape closes the question before anything outside it sees the key.
  - An unimportant upstream pushes at once.
  - An unreadable record pushes nothing.
  - Naming a branch updates the marker, and a record made after the panel read it still asks.
  - The push is bound to the upstream that was checked.
  - An upstream that is not a remote branch still gets push()'s explanation.
  - Names in the question are spelled out.
- `RepositoryActions.test.tsx` (+6):
  - The warning and label appear only for the recorded default.
  - The unknown-default hint, and naming the destination and removing it.
  - Naming from the field; a rejected name is shown beside it without locking the panel.
  - A destination that became important stops the publish and shows why.
  - An important destination the person already saw publishes without a second question.
  - No branch is offered while the checkout is detached.
- Mutation checks: 46, each caught by a failing test. Among them:
  - the default matched on any remote;
  - importance guessed from "main";
  - a push without asking;
  - an unreadable record treated as unimportant;
  - the click trusting the reason read earlier;
  - the confirmation not pushing;
  - no fresh check on *Publish*;
  - the check blocking a reason already shown;
  - focus not moved in or returned;
  - Escape leaking out;
  - remotes with a slash missed;
  - the per-worktree Git directory used as the key;
  - names not spelled out.

**Native verification** (sandbox build; evidence `design/review/phase10b/`, 1× captures of the workspace sidebar). The fixture, under the sandbox home, was a bare repository `guard-remote.git` and a clone `guard`. They were made with the fixture's identity and without the personal Git configuration, and the remote was a local path. The clone recorded `origin/HEAD → origin/main` and was one commit ahead.

| Step | Result | Evidence |
|---|---|---|
| `cd ~/projects/guard` in a Glyph terminal | The upstream line read "origin/main · ↑1 ↓0 · asks before push", and the button *Push ↑1…* | `34-push-asks-marker.png` |
| *Push ↑1…* | The question appeared; its accessible name was "Push 1 commit to origin/main? main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD)." *Push ↑1…* was disabled while it was open. The bare repository's `main` was unchanged | `35-push-question.png` |
| *Cancel*, then *Push ↑1…* and Escape | Each closed the question; the bare repository was unchanged | — |
| *Push ↑1…*, then *Push to origin/main* | The bare repository's `main` became the clone's commit, and the line read "↑0 ↓0 · asks before push" | `36-push-confirmed.png` |
| No upstream and no record (`git branch --unset-upstream`, `git remote set-head origin -d`), then *Publish branch* | No warning; the button read *Publish branch*. The section said the clone has no record, and offered *Ask before publishing to main* | `37-publish-default-unknown.png` |
| With the panel open, `git remote set-head origin main` in another shell; the review box ticked; *Publish branch* | Nothing was published. The toast "Publishing branch failed" said "main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD). Review the destination again before publishing." The review box gained the warning, the box was cleared and the button read *Publish to main* | `38-publish-recorded-after-load.png` |
| `release` typed into *Another branch*, then *Ask before publishing* | `release` was listed as "named for this repository", with *Remove*. The field was cleared | `39-publish-named-branch.png` |
| A linked worktree `guard-linked` (`git worktree add`), opened through a Glyph terminal; *Publish branch*; destination `release` | The same list: `main` as origin's default, `release` as named. The review box said "You asked Glyph to check with you before publishing to release in this repository." The button read *Publish to release* | `40-publish-named-in-linked-worktree.png` |
| *Remove* | `release` left the list in both folders, and the warning went | — |
| Graphite, AMOLED and Light, each set in the sandbox config and relaunched; *Push ↑1…* | The question in each appearance; *Cancel* left the remote unchanged | `42-push-question-graphite.png`, `43-push-question-amoled.png`, `44-push-question-light.png` |
| Cleanup | The fixture folders were deleted and the sandbox config restored. relay's HEAD and `git status --porcelain` matched the state before the run. `release` was removed with *Remove* in each build, so no names remain | — |

Captures 34–39 were taken on the build before the defect below was fixed. The fix changes no pixels in them.

**Defects found and fixed during verification:**
- macOS corrected branch names as they were typed. After `release` was typed as the destination and focus moved on, the field read `Release`: the review box said `origin/Release`, and *Publish* would have created a second branch (`41-destination-autocorrected-before-fix.png`). The Git fields whose text must stay exact now turn off correction, capitals and spelling marks:
  - in Publish, the destination and the branch to ask about;
  - in Branches and Worktrees, the new branch name;
  - in Worktrees, the folder name;
  - the three searches.
  Commit, stash and checkpoint messages are prose and keep them. Shared as `EXACT_INPUT` (`src/git/exactInput.ts`); tests in `RepositoryActions.test.tsx`, `WorktreesPanel.test.tsx` and `SourceControlPanel.test.tsx`. On the rebuilt app, the destination stayed `release` after focus moved, and no correction was offered.

**Not verified natively:** a record that cannot be read, and names with bidirectional controls. Both are covered by tests.

**Seen during verification, not part of this work:** editor tabs are remembered per workspace and reopened only for the folder Glyph starts in. One relaunch started in the linked worktree, and the terminal then changed back to relay with no relay file open. That recorded relay as having no open files, so relay's `src/cache/index.ts` tab was not reopened on the next launch. It was reopened by hand. This is recorded for the tab-management work, which keeps workspace isolation.

**Test driver notes:** `focus "AXTextField::<name>"`, then `text`, types into a field that is not autofocused. Backspace is key 51.

## 9. One wording for repository state, and the linked-worktree mark

Roadmap §5b asks for "the same names, states and wording" wherever Glyph shows the repository. Before this change, each surface wrote its own text. The commonest case was a detached HEAD: `head()` reports the commit's 8-character hash in place of a branch name, so most surfaces showed a bare hash as if it were a branch. Ask Glyph's project summary said "On 1a2b3c4d", and the prompt sent to the model said "branch 1a2b3c4d". The status bar menu also showed "↑0 ↓0" for a branch with no upstream, which reads as in sync. Code: `src/git/repositoryWording.ts`, used by every surface below.

| State | Before | Now |
|---|---|---|
| Detached HEAD | The hash alone in the status bar, its menu, the editor footer, the Git activity strip, Context and the review header. "On 1a2b3c4d" in the project summary and starters. "Detached HEAD · 1a2b3c4d" in Source Control; "1a2b3c4d · detached HEAD" in Publish; "Detached at 1a2b3c4" (7 characters) in Worktrees | "Detached at 1a2b3c4d" everywhere |
| A branch without commits | "main", with "first commit" beside it in Source Control | "main · no commits yet". Source Control keeps the branch picker as "main", with "no commits yet" beside it |
| Changes | "5 changes", "0 changes", "5 changed", "5 changed files" | "5 changes", "1 change", "No changes" |
| Upstream | In the menu, "↑0 ↓0" even without an upstream. In Source Control, "No upstream configured" | "↑1 ↓0", "No upstream", "Upstream unavailable" (deleted on the remote), or in full "origin/main · ↑1 ↓0" |

Phase 08C's capture of the menu (`phase08c/04-status-menu.png`) shows the old "↑0 ↓0" for relay, which has no remote.

The surfaces:
- the terminal status bar, its menu and its tooltip;
- the editor footer (its tooltip is now "Workspace Git: …");
- the Git activity strip;
- Source Control, *Publish & tracking*, Worktrees and the review header;
- in Ask Glyph: the project summary, the conversation starters, Context, and the prompt. The prompt keeps its own sentence but now says "detached HEAD at 1a2b3c4d" or "branch main (no commits yet)".

**One deliberate difference.** For a repository with no remote, the status bar menu says "No upstream" and Source Control says "Local only · no remote". Source Control's snapshot already lists the remotes. The status bar would need one more Git read on every refresh to know, and "No upstream" is true either way.

**Ahead and behind say where they come from.** The status bar item's tooltip and the menu row's tooltip end with "origin/main · ↑1 ↓0 as of the last fetch". No remote is asked, as before.

**Linked worktree.** A folder made by `git worktree add` shares its history with another folder. Before, nothing said so outside the Worktrees view.
- Source Control shows "Linked worktree" beside the branch, with "Shares its history with <main worktree>" on hover.
- The status bar menu adds "Linked worktree of <main worktree>" under the folder. The bar's tooltip ends with "Linked worktree".
- `worktreeLink` compares `git rev-parse --git-dir` with `--git-common-dir`. When the shared directory is a bare repository, the bare repository is named.

**No new polling.**
- The status bar used to read HEAD twice per refresh, once for the branch and once for ahead and behind. `branchState` reads it once, which saves two Git processes per refresh.
- The linked-worktree read happens once per folder in the status bar, and in Source Control when the repository root changes. It is never repeated on the 10-second refresh.
- `branchAheadBehind`, now unused, is removed.

**Tests:**
- `repositoryWording.test.ts` (5): every state of each label, the 8-character hash, and the shared folder for a main worktree, a Windows path and a bare repository.
- `client.integration.test.ts` (+1, real Git):
  - `headState` and `branchState` for a branch without commits, a branch one commit ahead of its upstream, and a detached HEAD;
  - `worktreeLink` in a main worktree and in a linked one.
- `TerminalBottomBar.test.tsx` (+3):
  - the bar, menu and tooltip wording;
  - a detached HEAD without an upstream;
  - the linked worktree, read once per folder and not on each refresh.
- `StatusBar.test.tsx` (+1): the editor footer for a detached HEAD and a branch without commits.
- `SourceControlPanel.test.tsx` (+3):
  - the branch, detached, no-commits and unavailable wording;
  - the linked-worktree mark: read when the repository changes, and no stale mark while a new read is pending;
  - both marks at once, kept together (see below).
- `projectLens.load.test.ts` (2, new): the loader records detached and no commits, and reads no HEAD outside a repository.
- The existing tests now check the new wording and detached cases:
  - `projectLens.test.ts`, `projectLensSummary.test.ts`, `conversationStarters.test.ts`, `ProjectLensSurface.test.tsx` and `ContextPanel.test.tsx`;
  - `WorktreesPanel.test.tsx` (exactly 8 characters);
  - `GitReviewPanel.test.tsx` (+1, the header).
- Mutation checks: 24, each caught by a failing test. Among them:
  - a detached HEAD shown as a bare hash;
  - 7 characters for the hash;
  - changes called "changed files";
  - "↑0 ↓0" shown without an upstream;
  - a gone upstream shown with counts;
  - the project summary's loader not recording a detached HEAD;
  - the worktree read on every refresh;
  - a stale mark kept from another repository;
  - the marks split apart;
  - the separator read aloud.

**Native verification** (sandbox build; evidence `design/review/phase10b/`, full-window 1× captures). The fixture was made with the fixture's identity, without the personal Git configuration, and with a local remote:
- a bare repository `aware-remote.git`;
- a clone `aware`, one commit ahead, with one modified file;
- a linked worktree `aware-linked`, detached at the commit before;
- later, a repository without commits `aware-empty`, and an orphan linked worktree `aware-orphan` (`git worktree add --orphan`).

| Step | Result | Evidence |
|---|---|---|
| relay (no remote, 5 changes) | Bar "⑂ main 5 changes". Menu row "main · 5 changes · No upstream". Source Control "Local only · no remote" | `45-wording-relay-local-only.png` |
| `cd ~/projects/aware` | Bar "⑂ main 1 change ↑1". Menu row "main · 1 change · ↑1 ↓0". Source Control "origin/main · ↑1 ↓0 · asks before push" | `46-wording-ahead-of-upstream.png` |
| `cd ~/projects/aware-linked` | Source Control "Detached at 31096f50", with "Linked worktree". Bar "⑂ Detached at 31096f50". The menu said "Linked worktree of …/projects/aware", and its row read "Detached at 31096f50 · No changes · No upstream" | `47-wording-linked-worktree-detached.png` |
| The Ask Glyph tab, then *More Git actions* → *Worktrees…* | Editor footer "Detached at 31096f50". Worktrees listed "aware-linked Detached at 31096f50" | `48-wording-worktrees-and-footer.png` |
| A branch `topic` pushed with `-u`, deleted on the remote, then `git fetch --prune` | Source Control "origin/topic · unavailable", with *Repair tracking*. Bar "⑂ topic 1 change". Menu row "topic · 1 change · Upstream unavailable" | `49-wording-upstream-unavailable.png` |
| `cd ~/projects/aware-empty` (after `git init`) | Bar and menu "main · no commits yet", and the row "No changes · No upstream". Source Control "main" with "no commits yet", and "Local only · no remote" | `50-wording-no-commits-yet.png` |
| The relay task in Ask Glyph | Its context line read "relay · main · 5 changes" | `55-wording-task-context-line.png` |
| A new conversation for relay | "On main, 5 changes". The starter read "Review my 5 changes", "On main · attaches the project summary" | `51-wording-project-lens-and-starter.png` |
| `cd ~/projects/aware-orphan` | Before the fix below: "no commits yet" mid-line, "Linked worktree" at the end. After it: "no commits yet · Linked worktree" together at the end | `52-marks-split-before-fix.png`, `53-marks-grouped-after-fix.png` |
| `aware`'s `main` one ahead and one behind (a commit pushed from another clone, then fetched) | Source Control "origin/main · ↑1 ↓1 · asks before push", with *Review 1 outgoing* and *Review 1 incoming*. Bar and menu row "main · 1 change · ↑1 ↓1" | `54-wording-diverged-upstream.png` |
| Cleanup | The fixture folders were deleted. The terminal went back to relay, and relay's `src/cache/index.ts` tab was reopened. relay's HEAD and `git status --porcelain` matched the state before the run, and the sandbox config matched the original | — |

**Defect found and fixed during verification.** An orphan linked worktree shows both marks, "no commits yet" and "Linked worktree". Each had its own `margin-left: auto`, so they split the free space between them and "no commits yet" sat mid-line (`52`). They are now one group at the end of the line, separated by a "·" that screen readers skip (`.git-branch-marks`). The test in `SourceControlPanel.test.tsx` failed against the old markup.

**Not verified natively:**
- Tooltips. The driver cannot hover, and its Accessibility helper reads names, not help text.
- The project summary for a detached HEAD or a branch without commits. A conversation's folder is chosen in a native folder dialog that the driver does not operate.
- All of these are covered by tests.

The appearances were not recaptured: only layout changed (`.git-branch-marks`), and the marks keep the existing muted colour.

**Seen during verification, not part of this work:**
- The sandbox's shell prompt, a Powerlevel10k fixture theme, names a detached HEAD by a matching ref ("remotes/origin/HEAD"). That is the shell, not Glyph.
- Relaunching in another folder again dropped relay's editor tab (the issue recorded in §8). It was reopened by hand.
- The two empty conversations opened to read the project summary stay under *Not started*, where Glyph keeps unstarted chats.

**Test driver notes:** `press` does not open a Radix menu trigger, such as the status bar's ··· (`AXPopUpButton::Terminal status details and preferences`), because Radix opens on pointer-down. `focus` it, then Return (key 36), opens it. *More Git actions* is an `AXDisclosureTriangle`.

**Next in §5b.** The repository identity check moves to 10C. It compares a repository with the one a task or approval recorded, and that record is 10C's task provenance. Commit author and authentication identity are the multi-account item, next in 10B.

## 10. Commit identity: the author Git would record, and the corrections it would need

Roadmap §5b lists "commit author and authentication identity" among what Glyph should show. The roadmap's *Multi-account developer identity* asks for a Git Identity Manager. It inspects these separately:
- the account;
- the commit author;
- the transport, with the remotes;
- signing;
- repository-specific config.

It proposes corrections for review and never rewrites Git config or remotes without explicit approval. Code: `src/git/commitIdentity.ts` (reading and the two corrections), `src/git/CommitIdentityLine.tsx` (Source Control), `src/git/identityRequests.ts` (the Command Center).

**Audit.**
- Connections (08B) listed the GitHub CLI's signed-in accounts on request (`gh auth status`). It read a commit identity through the Rust command `connection_git_identity`, which ran `git config` with every `GIT_*` variable removed. So it missed an author set by `GIT_AUTHOR_EMAIL`, and it reported `user.email` only.
- It never said when Git would fall back to an address guessed from the computer, or would refuse to commit.
- Source Control showed no author at all.
- Connecting, switching, labelling and assigning GitHub accounts cannot be verified without a real GitHub sign-in, which is not authorized. The sandbox's GitHub CLI is found by Connections but signed in to nothing.

**What Git would record.** The author is read through the same Git, with the same environment, that commits:
- `git var GIT_AUTHOR_IDENT` gives the author Git would record now. When it fails, Git refuses to commit ("No commit author set").
- The same with `-c user.useConfigOnly=true` tells a configured author from Git's fallback. A configured author is in Git config, or in `GIT_AUTHOR_NAME` and `GIT_AUTHOR_EMAIL`. The fallback is the `EMAIL` variable, or a guess from the computer's user and host names ("not set in Git config").
- `git config --show-scope --show-origin` names where each value comes from: this repository, this worktree, global or system config, or a file global config includes, with its path. `author.*` outranks `user.*`. Git trims certain characters from both ends of a value, and the comparison does the same.
- Signing: `commit.gpgSign`, `gpg.format`, `user.signingKey` and `gpg.ssh.defaultKeyCommand`. A key written into config is named as such; its text is not shown.
- Remotes: only the host and transport of each fetch and push address. A password, or a user name that is an access token (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, `glpat-`), is reported as present and never shown.
- Reading runs `git var`, `git config` and `git remote` only, which a test checks.

**Where it shows:**
- **Source Control.** "Commits as Name <email>" under the upstream line, with "· not set in Git config" for a fallback, or "No commit author set", and the number of problems. It is a disclosure, with the branch picker's chevron. Its details list the problems, each with a correction where Glyph can offer one, and then Author (with where it comes from), Signing and Remotes.
- **Settings → Connections.** The Git identity row uses the same reader and wording. Its labels are "Configured" (green), "Not set in Git" (amber), "Not set here" (hollow), "Checking…" and "Could not read". Before, it said "Not set here" while reading and after a failed read, and its dot was amber in every state. `connection_git_identity`, its Rust helpers and its test are removed. The section note now says Glyph changes Git configuration and remotes only when asked. It used to say "does not change", which Source Control's corrections would make untrue.
- **The Command Center.** *Show Git commit identity* opens Source Control with the details open. Focus stays where the Command Center returns it, as with *Open source control*. The palette is modal while a command runs and restores focus when it closes.

**Problems and corrections.** Only problems Git itself would hit, or a secret stored in plain text:

| Problem | What Git does | What Glyph offers |
|---|---|---|
| No author | Refuses to commit | *Set an author for this repository…*: a name and address, checked before anything is written. Line breaks, control characters and `<` or `>` are refused, as are spaces in the address, a leading hyphen, anything but one `@`, and very long values. Saved with `git config --local`, so the repository's worktrees share it. Global config is never changed |
| A fallback address | Records the `EMAIL` variable or a guessed address, which pushed commits keep | The same form. The guessed address is never offered back |
| SSH signing without a key | Refuses to commit | Shown so the failure is expected. Setting a key, or turning signing off, is left to the person |
| A password or token in a remote's address | Keeps it in plain text in the repository's config | *Remove it from the address…* shows the address that will be saved and asks. Then `git remote set-url [--push]`. This works for a remote with exactly one address of that kind, and for a push address only when the remote has its own. Otherwise Glyph says to use `git remote set-url` in a terminal |

**Committing.** The author is read again just before each commit:
- With no author, Glyph refuses with its own message: "No commit author is set for this repository. Set one under “No commit author set” above, or with git config."
- With a fallback address, Glyph asks first: "Commit as Name <email>? No email is set in Git config for this repository, so Git would record this one, … Pushed commits keep it."
  - *Commit anyway* commits with that address only. If the address has changed by then, Glyph asks again.
  - *Set an author…* opens the form.
  - *Cancel* returns to the Commit button.
- The line reads again after each attempt.

**No polling.** The identity is read when the repository changes, after each commit attempt, and each time the details are opened (config may have changed in a terminal). It is never read on the 10-second refresh.

**Tests:**
- `commitIdentity.test.ts` (7):
  - config output, Git's booleans and the author line;
  - remote addresses: schemes, `host:path` addresses, Windows drive letters and token user names;
  - removing user information, declined when the address keeps a query;
  - SSH signing without a key;
  - the author checks.
- `commitIdentity.integration.test.ts` (5, real Git, isolated from personal config):
  - where the author comes from: this repository, global config, and a file global config includes for the folder (`includeIf`), with `author.email` over `user.email`. Only `git var` and `git config` run.
  - an author from the environment, including one that overrides `author.email` and equals `user.email`; Git's fallback through `EMAIL`; and no author at all.
  - signing as configured, a boolean set without a value, and SSH signing without a key, which a real commit then refuses.
  - remotes summarized without their credentials. Removal from a fetch address, and from a push address only when the remote has its own; several addresses are declined.
  - setting the author from a linked worktree writes the shared repository config, never global config.
- `CommitIdentityLine.test.tsx` (6):
  - the problems and corrections;
  - the form's checks, saving, and Git's error;
  - the removal question, with Escape and focus;
  - reading again on opening and for another repository;
  - escaped control characters;
  - a request from the Command Center or the commit question, handled once.
- `SourceControlPanel.test.tsx` (+4):
  - the author is read with the repository, after a commit and on opening, never on refresh;
  - the question before committing with a fallback address;
  - the form opened from the question, and the refusal without an author;
  - a Command Center request before and after Source Control mounts, and no repeat after a remount.
- `ConnectionsFile.test.tsx` (+3): the shared reader and wording; the fallback, checking and failed states; no author.
- Mutation checks: 31, each caught by a failing test. Among them:
  - `author.*` not outranking `user.*` (missed at first; the environment case above was added for it);
  - no trimming before the comparison;
  - a fallback counted as configured;
  - a key command ignored;
  - a token user name not flagged;
  - a query kept;
  - a push address cleaned without its own `pushurl`, and `--push` dropped;
  - only the name saved;
  - a fallback committed without asking, or the agreed address ignored;
  - a request taken only after Source Control mounts;
  - a request never acknowledged, which reopened the details after a remount.

**Native verification** (sandbox build; evidence `design/review/phase10b/`, full-window 1× captures). A fixture `~/projects/ident` was made with the fixture's identity and without the personal Git configuration. Its remote is a `.invalid` address, which can never be reached.

| Step | Result | Evidence |
|---|---|---|
| relay; *Commits as Fixture <…>* opened | Author "From global config (…/home/.gitconfig)", Signing "Not signed", Remotes "None" | `56-identity-global-author.png` |
| `cd ~/projects/ident` (SSH signing on with no key; `origin` with `fixture:not-a-real-token@` in its address) | "Commits as Fixture <fixture@example.invalid> › 2 problems". The details named the signing problem, and "origin’s address includes a password or token…", with *Remove it from the address…*. Remotes read "example.invalid over HTTPS, with a password or token in the address". The token appeared nowhere | `57-identity-problems.png` |
| Settings → Connections | Git identity "Configured" (green); the author, "email from global config (…)"; "Pushes to example.invalid over HTTPS, with a password or token in the address." | `58-connections-git-identity.png` |
| *Remove it from the address…* | "Remove the password or token from origin’s address? It will be saved as https://example.invalid/org/ident.git…", with *Remove password or token* and *Cancel* | `59-remove-token-confirm.png` |
| *Remove password or token* | 1 problem left. `remote.origin.url` was `https://example.invalid/org/ident.git`; no push address was added, and the token was no longer in `.git/config` | `60-token-removed.png` |
| A staged change; *Commit staged* | Git refused with "fatal: either user.signingkey or gpg.ssh.defaultKeyCommand needs to be configured". No commit | `61-signing-refused-by-git.png` |
| Signing turned off in the fixture; the sandbox's global config without `user.email` and with `user.useConfigOnly`; *Commit staged* | Glyph refused before running Git. The line read again: "No commit author set › 1 problem", and "Git will refuse to commit here until an author name and email are set in Git config." | `62-no-author-refused.png` |
| Settings → Connections | "Not set here" (hollow): "No commit author is set for this workspace. Git will refuse to commit until one is set." | `63-connections-no-author.png` |
| *Set an author for this repository…* with "Fixture Local" and "fixture-local" | "Enter an address with one @, such as you@example.com." Nothing was written | `64-author-form-check.png` |
| The address completed; *Save for this repository*; *Commit staged* | Saved in the fixture's `.git/config`; the sandbox's global config was byte-identical. The line read "Commits as Fixture Local <fixture-local@example.invalid>", from "this repository’s config (.git/config)". The commit's author and committer were Fixture Local, unsigned | `65-author-set-for-repository.png` |
| The sandbox's global config with a name and no address, and the fixture's author removed; *Commit staged* | Read through the Accessibility tree only, because Git's guess contains this computer's user and host names (shown here as ‹guess›). The line read "Commits as Fixture <‹guess›> · not set in Git config › 1 problem". Author: "Name from global config (…); email from the EMAIL variable, or a guess from this computer’s user and host names". The question was "Commit as Fixture <‹guess›>? …", with *Commit anyway*, *Set an author…* and *Cancel*. *Cancel* closed it without committing. *Set an author…* opened the form with the name "Fixture" and an empty address | — |
| Two problems again, in Carbon, Graphite, Pitch Black and Light (each set in the sandbox config and relaunched), with the removal question open | Each appearance. In Light, the problems and their count use the light-theme amber | `66-identity-carbon.png`, `67-identity-graphite.png`, `68-identity-pitch-black.png`, `69-identity-light.png` |
| Files in the sidebar; Command Center, "commit identity" | *Show Git commit identity*, under Git. Return opened Source Control with the details open | `70-command-center-identity.png`, `71-command-center-opens-identity.png` |
| Cleanup | The terminal went back to relay, and relay's `src/cache/index.ts` tab was reopened. The sandbox's Git config and settings were restored and matched their originals byte for byte. The fixture was deleted. relay's HEAD and `git status --porcelain` matched the state before the run | — |

**Defects found and fixed:**
- *Found natively.*
  - The closed line looked like plain text, with nothing to show it opens. It now has the branch picker's chevron: pointing right when closed, down when open, hidden from assistive technology (`aria-expanded` already said it), with no animation.
  - "No author name or email is set" was wrong when only the address was missing; the fixture had a name. It now reads "until an author name and email are set".
  - "this repository's config" and three other strings used straight apostrophes; the rest of the interface uses ’.
- *Found while adding the Command Center entry.* The request that opens the form from the commit question was a counter. Source Control remounts the line after a folder Git cannot read, and the form would have opened again by itself. Requests are now handled once and cleared.

**Not verified natively:**
- The fallback address on screen: Git's guess contains this computer's user and host names. The sandbox launcher clears `EMAIL`, so a fixture address could not stand in. It was read through the Accessibility tree, as above.
- Focus. Neither the driver nor System Events reports focus in an app that is not frontmost. Focus is covered by tests: the question, the form, Escape and Cancel.
- Tooltips, as in §9.
- GitHub accounts. *Show accounts* was not pressed, so nothing was sent to GitHub.

**Not built, and why:**
- *GitHub accounts: connecting, labels, a default, switching, disconnecting, reviewing scopes, and assigning an account to a workspace or repository.* This needs the operator's decision.
  - The GitHub CLI holds the accounts and has one active account per host for every program on the computer. Switching it from Glyph would switch it for terminals and other tools too, which the roadmap forbids ("never change global gh authentication silently").
  - Accounts scoped to a workspace need one of two things. Glyph could hold its own tokens, which means a credential store, a sign-in flow and a token per account. Or each workspace could keep its own GitHub CLI configuration, which means signing in again for each one.
  - Until the operator chooses, Connections lists the accounts on request and switches none.
- *A mismatch between a repository's owner and the commit address or account.* Nothing local reliably links an address to an account, so it would be a guess. Roadmap §5b: never infer authentication.
- *Signing corrections.* Glyph does not create or choose keys.

**Seen during verification, not part of this work:**
- Relaunching after the terminal had moved to another folder dropped relay's editor tab again (§8). It was reopened from the Command Center.
- Connections finds the GitHub CLI by its own search, though `gh` is not on the sandbox shell's PATH. It reports "Not signed in".
- A commit message typed but not committed did not survive a relaunch.

**Test driver notes:**
- The Command Center takes typed text, and Return runs the selected row.
- ⌘A does not reach a field in an app that is not frontmost, as PHASE09 records. Append to a field instead of replacing its text. The first try here appended to the address and saved a valid but unintended one; the step was redone with the author removed in a terminal (`64`, `65`).
- Toasts close after a few seconds, so capture them within about a second of the action.

**Next in 10B.** Multiple repositories per workspace (§11). The account model waits for the operator's decision above.

## 11. Several repositories in one workspace folder

Roadmap §5 asks for multiple repositories per workspace. Code: `src/git/workspaceRepositories.ts` (finding them, and the check before opening one), `src/git/WorkspaceRepositoryList.tsx` (the list), `src/git/openedRepository.ts` (the repository Source Control has open, which the other Git views read).

**Audit.** The workspace folder follows the terminal (`syncWorkspaceRootToCwd`): a pinned project root, else the repository's top folder, else the folder itself. Source Control, History, Issues, the Git history dialog and the incoming and outgoing review all read that one folder.
- A folder that holds repositories without being one, such as a projects folder or a product folder with its front end and back end, showed "Not a Git working tree". The only way to commit in one of them was to move the terminal into it.
- With that folder pinned as a project root, moving the terminal did not help. The workspace stays at the pinned folder, so Source Control kept saying "Not a Git working tree" while the terminal was inside a repository. (Folders pinned earlier still behave this way; nothing can pin one now, as noted below.)
- The incoming and outgoing review refused any repository the workspace folder was not inside ("The workspace changed…"), so it could not have reviewed a repository below the workspace folder either.

**Finding the repositories reads folders, never Git.** A repository's own config can name programs that Git runs even to report status: an `fsmonitor` hook, a clean filter for files whose timestamps changed, a hook when the index is written. A folder that holds repositories may hold one that was downloaded or unpacked rather than cloned, with a config nobody has read. So Glyph runs Git in a repository only once it is opened. Until then the list shows names, not branches or changes. A real-Git test configures an `fsmonitor` hook that leaves a marker. Finding the repository and checking it before opening leave no marker. Reading its status, as Source Control does once it is open, does leave one, so the trap is real and the first two checks are not empty.

What is searched:
- The workspace's folders and the folders inside them (two levels), breadth first, eight folders at a time.
- A folder with a `.git` folder or file is a repository. A `.git` file is a linked worktree's or a submodule's; a link named `.git` does not count. A repository's own folders are not searched.
- Skipped: hidden folders, links (they can leave the workspace or loop), and dependency and build folders, which can hold Git checkouts of their own (`node_modules`, `bower_components`, `vendor`, `target`, `dist`, `build`, `out`, `Pods`, `DerivedData`, `__pycache__`, `venv`).
- At most 50 repositories and 400 folders. The list says when it stopped early and how many folders could not be read. A folder that cannot be read is skipped; the workspace folder itself must be readable.
- Not searched at all: the home folder, the folders above it, and the folders of drives (`/Volumes`, `/mnt`, `/media`, `/run/media`). They hold everything, and on macOS reading Desktop, Documents or Downloads asks for permission. Source Control says so, and says what to open instead (`77`).

When: when the list first shows for a workspace folder, and when the person presses *Search again* or *Refresh local status*. Never on the 10-second status refresh. The last search is kept, so going back from a repository shows the list at once; another workspace folder is searched afresh.

**The list** replaces "Not a Git working tree" when the folder holds repositories:
- "Repositories in multi 3", each by its path from the workspace folder, the parent part dimmed ("services/auth").
- "Terminal" beside the repository the local terminal's folder is in, which happens when the workspace is a pinned folder. A remote terminal's folder is on another computer, so it marks nothing.
- "Open one to see its branch and changes. Glyph runs Git only in the repository you open."
- Names with control or bidirectional characters are spelled out, as in the file explorer.
- With none found: "No repositories in multi or two folders down. Open a folder inside a local repository to review changes.", with *Search again*.

**Opening one** asks Git first (`rev-parse --is-inside-work-tree`, then `--show-toplevel --show-prefix`). Glyph opens the folder only when Git reads it as the top folder of a repository. A `.git` folder Git does not accept, or a config whose `core.worktree` names another folder, gets "Git doesn’t read broken as the top folder of a repository, so Glyph didn’t open it." (`76`) Nothing is opened if the workspace changed meanwhile.

**An opened repository** is shown as the workspace's own repository would be: status, staging, commit, push, branches, stashes, checkpoints, worktrees, reviews and the commit identity. Above it, "‹ multi / api" leads back to the list.
- History, Issues, the Git history dialog and the incoming and outgoing review read the opened repository (`useGitRoot`). The review's check now compares with it, so a repository below the workspace folder can be reviewed.
- The commit message is kept per repository.
- The opened repository is kept per workspace folder for the session. Moving the terminal elsewhere and back finds it still open.
- *Back* is unavailable while a Git action runs.
- A repository that stops being one says so ("api is no longer a Git repository.") with the way back.
- Unsaved editor files are checked under both the folder found and the top folder Git reports, and editors are told of changes under both. The two differ when the path goes through a link, such as `/tmp` on macOS.

**Tests:**
- `workspaceRepositories.test.ts` (7): what is found and in what order; what is not searched, by the folders read; unreadable folders; the limits, including that it stops reading once it has enough; reading eight at a time and stopping when asked; the folders not searched; the check before opening.
- `workspaceRepositories.integration.test.ts` (2, real folders and real Git, isolated from personal config): repositories and a linked worktree found with no Git run, dependency folders and links never read, and only a repository's top folder opened (an empty `.git` folder and a `core.worktree` elsewhere are refused); the `fsmonitor` trap above.
- `WorkspaceRepositoryList.test.tsx` (9): the list, the Terminal mark, opening and its refusals, a workspace that changes while opening, the kept search, the folders not searched, the empty and unreadable cases, the per-render check that one folder's list is never returned for another, and spelled-out names.
- `openedRepository.test.ts` (2): one opened repository per workspace folder; only a folder inside it.
- `SourceControlPanel.test.tsx` (+6): opening and going back without searching again; Refresh searching again only while the list shows; a commit message per repository; a repository that is no longer one; unsaved files and change notices under both names; *Back* while an action runs.
- `GitReviewPanel.test.tsx` (+1) and `GitAuxPanels.test.tsx` (+2): the review, History, Issues and the history dialog read the opened repository, and say plainly when the folder is not a repository.
- Mutation checks: 47, each caught by a failing test. One survived at first: dropping the check that keeps a new folder's first render from returning the previous folder's search. That frame lasts one paint, so the DOM tests never saw it; the per-render test was added for it. Another, removing the folder limit, hung the run: with the limit gone, a pass could read no folder and loop forever. The limit and the batch size are now one check, so every pass reads at least one folder.

**Native verification** (sandbox build; evidence `design/review/phase10b/`, full-window 1× captures). A fixture `~/projects/multi` was made with the fixture's identity: `api` (one change), `web` (on `feature/login`, clean), `services/auth`, `docs` (not a repository), two repositories that must be skipped (`node_modules/left-pad`, `.cache/tool`) and `relay-link`, a link to relay.

| Step | Result | Evidence |
|---|---|---|
| `cd ~/projects/multi` | "Repositories in multi 3": api, services/auth (its parent part dimmed) and web, with the note. The dependency, hidden and linked folders were not listed | `72-repositories-list.png` |
| *Open api* | "‹ multi / api" above main, "Local only · no remote", "Commits as Fixture <fixture@example.invalid>" and `src/server.ts` modified | `73-repository-opened.png` |
| *History* | The history of `…/multi/api`: "1 commit loaded from the current branch", "Start the API" | `74-history-follows-repository.png` |
| *‹ multi*, with History still open | The list came back at once. History, now reading multi, said "Not a Git working tree. Open a repository in Source Control to see its history." | `75-history-not-a-repository.png` |
| `broken/` with an empty `.git` folder, and `private/` with no permissions, added; *Search again*; *Open broken* | "Repositories in multi 4", "Git doesn’t read broken as the top folder of a repository, so Glyph didn’t open it." and "1 folder inside it could not be read." | `76-refused-and-unreadable.png` |
| `cd ~` | "Not a Git working tree. Open a folder inside a local repository, or the folder that holds your repositories, to review changes. Glyph doesn’t search your home folder or the folders above it." | `77-home-not-searched.png` |
| The list in Carbon, Graphite, Pitch Black and Light, each set in the sandbox config and relaunched; in Light, *Open web* | Each appearance. web: "‹ multi / web", feature/login, "Working tree clean" | `78-repositories-carbon.png`, `79-repositories-graphite.png`, `80-repositories-pitch-black.png`, `81-repositories-light.png`, `82-repository-opened-light.png` |
| Cleanup | The sandbox config was restored and matched its original byte for byte; its Git config was never changed. The terminal went back to relay and relay's `src/cache/index.ts` tab was reopened. The fixture was deleted. relay's HEAD and `git status --porcelain` matched the state before the run | — |

**Defects found and fixed:**
- *Found natively.*
  - Going back to the list with History open showed Git's own error in red ("fatal: not a git repository…"). That was already what History showed for any workspace folder that is not a repository; this change made it common. History, the Git history dialog and Issues now ask Git whether the folder is a repository first, and say so plainly. A failure to ask is still an error, with Retry.
  - The back control's gaps were uneven, from the button's padding. They are now even, and the padding still leaves room for the focus ring.
  - "1 commits loaded", "1 open issues loaded" and "1 matches" now use the singular.
  - The home-folder message said what Glyph does not do, but not what to do instead. It now says to open the folder that holds the repositories.
- *Found by mutation testing.* The folder limit was checked apart from the batch size, so without it a pass could read no folder and loop forever. They are now one check.

**Not verified natively:**
- The Terminal mark. It needs a pinned project root that holds repositories, and pinning has no control in the app now (see below). Tests cover it, including a remote terminal and a repository whose name begins the same.
- More than 50 repositories or 400 folders, and a folder of drives: tests.
- The incoming and outgoing review of an opened repository: the fixture has no remote. A test covers the check that used to refuse it.
- Focus and the keyboard order, as in §10: neither the driver nor System Events reports focus in an app that is not frontmost. Tooltips, as in §9.

**Seen during verification, not part of this work:**
- Pinning a project root has no control. `src/header/WorkspacePath.tsx`, the only place that offered "⚑ Pin as project root", is no longer mounted anywhere; roots pinned before still apply (`findProjectRoot`). The §1 audit row assumed it could still be done.
- Relaunching after the terminal had moved to another folder dropped relay's editor tab again (§8, §10). It was reopened from the Command Center.

**Test driver notes:**
- `press "AXButton::Open api"` opens a repository from the list, and `press "AXButton::Back to the repositories in multi"` goes back.
- Give a folder its permissions back before deleting the fixture.

**Not built, and why:**
- *All repositories at once*, each with its own commit box, as some editors show them. One is shown at a time; the list is one click away.
- *Branches and changes in the list*: they need Git in each repository, which the reason above rules out until it is opened.
- *A repository inside a repository* that is not a submodule: Source Control shows the outer one.
- *Searching deeper than two levels, or through links.*
- *Keeping the opened repository across restarts.*

**Status read: fsmonitor and hooks off (changed 2026-12-25, PRODUCTION_GUARD §5).** Source Control reads `git status` every 10 seconds in the workspace's repository. Until this change that read, through the general Git transport, left a repository's own `core.fsmonitor` and hooks on, so its `fsmonitor` hook ran when the person opened the repository, as a Git-aware shell prompt would. Glyph's own status read (`status()` in `src/git/client.ts`, which Source Control, the status bar, the Git activity strip and Project Lens share) now runs with `--no-optional-locks -c core.fsmonitor=false -c core.hooksPath=/dev/null`, as the Rust patch and checkpoint commands do. The integration test above now checks that opening runs no such hook, and that plain Git still would, so the trap is real. The cost: people who rely on fsmonitor in very large repositories lose it for Glyph's reads only, not for their own Git commands. **Left on purpose:** clean filters (`filter.<name>.clean` with `.gitattributes`) can still run for a file whose timestamps changed. Turning them off would make every Git LFS file read as changed, so they stay for the Phase 12 audit.

**Next in 10B.** Nothing else is open in 10B except the GitHub accounts, which wait for the operator's decision (§10). Next: the rest of tab management, then True terminal Focus Mode, then 10C.

## 12. GitHub accounts: several at once, one per repository, switched only when asked

The operator approved the Git Identity Manager on 2026-12-24, the decision §10 waited for. Glyph uses several GitHub accounts at once. A repository can have its own account and a workspace folder a default, and Glyph switches only when the person chooses. Four identities stay apart. Changing one never changes another, or another repository:
- the account Glyph's own GitHub requests use (the review's status and checks, Issues);
- the commit author (§10);
- how Git signs in to push: SSH or HTTPS, and the credential helper;
- signing (§10).

Code:
- `src-tauri/src/connections.rs`: `connection_gh_run` and `connection_github_active_account`.
- `src/git/githubCli.ts`: the one way Glyph runs gh.
- `src/connections/accountAssignments.ts`: accounts, assignments and defaults.
- `src/git/repositoryIdentities.ts`: remotes, credential helpers, and who a push signs in as.
- `src/git/RepositoryAccountLine.tsx`: the choice in Source Control.
- `src/connections/GitHubAccounts.tsx` and `stageGitHubCommand.ts`: Settings → Connections.
- `src/git/identityRequests.ts`: requests from the Command Center and the Context Bar.

**Audit.**
- Glyph's own gh commands (the review's status and checks, Issues, the CLI check) ran through the general `shell_run_command`. They ran as gh's active account, or as a token in the environment Glyph started in, and nothing said which.
- Those calls passed `timeout_secs`. Tauri reads `timeoutSecs`, so the limit was ignored and the default applied. Git's own calls still pass it this way (see *Outside this work*).
- Connections listed accounts with `gh auth status`, but read only the format of gh 2.40 and later. Earlier versions write "Logged in to github.com as <login> (<source>)", and those lines were skipped. A storage that is a file was shown as its path, which can include the home folder.
- Nothing said which account a push signs in as. gh's Git credential helper signs in as gh's active account, in every repository.
- *Open GitHub* types `gh issue list` and other commands into the active terminal and runs them there, as gh's active account. It is not part of this work (see *Outside this work*).
- gh 2.92 is installed here. Only `gh --version` and `gh … --help` were run. The options used below (`gh auth token --user`, `gh config get --host`) are taken from its help.

**The choices** (the lead's, in the brief):
- *gh keeps the credentials.* gh 2.40 and later keep several accounts per host in their own secure storage, with one active account for the whole computer. Glyph holds no token. To run a command as an account, the native side reads that account's token from gh (`gh auth token --hostname <host> --user <login>`). It gives the token to that one gh process, as `GH_TOKEN`, or as `GH_ENTERPRISE_TOKEN` for an Enterprise Server host. The token never reaches the interface, logs, errors or the screen, and never AI providers or agents.
- *Glyph never runs gh's sign-in, switch or sign-out.* It types them into a local terminal for the person to run, never presses Return, and first says that they change gh for every program on the computer.
- *Assignments are Glyph's own.* They are kept in local storage (`glyph.github.identity.v1`), never in `config.toml` or Git config. Git config, gh's active account and SSH config are never changed.

**Which account a repository uses** (its effective account):
1. Its own assignment.
2. Otherwise, the default of the closest workspace folder above its top folder, on the same host.
3. Otherwise, gh's active account, shown as "gh’s active account, not assigned". When gh would use a token from the environment Glyph started in, it says that instead ("the token in GH_TOKEN").

Every surface below names the account and where it comes from.

**Keying.** An assignment belongs to the repository's shared Git folder (`git rev-parse --git-common-dir`) and its GitHub remote (`host/owner/name`, lowercased).
- A repository's linked worktrees share its assignment, as they share its history, its config and the publish records of §8. Keying by the top folder, as the brief first suggested, would give each worktree its own.
- If the folder's GitHub remote changes, the record is stale. That happens when the folder is cloned again from another repository, or `origin` is pointed elsewhere. A stale record is shown and not used: "An assignment kept from when this folder’s GitHub remote was … is not used". Choosing an account replaces it.
- A moved or re-cloned repository is a new folder, so it starts unassigned.
- The GitHub remote is `origin` when that is a GitHub repository, else the first remote that is.
  - A GitHub host is github.com, a `*.ghe.com` host, or a host Glyph knows an account on.
  - `ssh.github.com` counts as github.com. An SSH port is dropped; a web port is kept.
- Workspace defaults are keyed by the workspace folder's path. A default covers the repositories whose top folder is inside that folder, at a folder boundary: `/work/app` does not cover `/work/application`.
- What is kept for each account: its host, its login, an optional label, and what the last check said (whether it was active, its state, its storage kind). Never a token or a storage path.
  - Accounts removed in Glyph are remembered, so that a check does not add them back.
  - Labels lose control and bidirectional characters and are at most 40 characters.
  - The lists are capped (32 accounts, 256 assignments, 64 defaults), and anything malformed in storage is dropped.

**The native runner** (`connection_gh_run`):
- *Allowed commands.* It runs only read-only commands: `pr view|list|checks|diff`, `issue view|list`, `repo view`, and `--version` on its own. Everything else is refused, including:
  - `auth` and `config`, which can print a token;
  - `api`, `extension` and `alias`;
  - anything that checks out, pushes, clones or merges, because Git hooks (repository code) would inherit the token;
  - `--web`, `--show-token`, `-w`, and combined short options such as `-wL`, up to `--`.
- Arguments are a list, never a shell line.
- *Accounts.* An account whose host or login fails gh's rules is refused before any token is read.
  - A token that cannot be read is an error in Glyph's own words, never a quiet fall back to another account. For example: "The GitHub CLI has no sign-in for fixture-gone on github.com. Add it again in Settings → Connections, or choose another account. Nothing was sent to GitHub."
  - A gh too old for `--user` gets "Glyph needs gh 2.40 or later".
  - With no account, gh makes its own choice, as in a terminal.
- *Environment.* The child gets the account's host as `GH_HOST`. Removed from it: the other token variables, `GH_REPO`, `GH_DEBUG` and the like, the Git repository variables (as in `shell.rs`), and `GIT_CONFIG_KEY_*`/`GIT_CONFIG_VALUE_*`. The person's own Git authentication (`GIT_SSH_COMMAND`, `PATH`) stays.
- *Bounds.* 30 s by default and at most 120 s. Reading the token is bounded to 10 s, and reading gh's active account to 5 s. Output is bounded as in `shell.rs`.
- *The token never comes back.* The token, and anything shaped like a GitHub token, becomes "[token hidden]" in output and errors. The process's debug description lists variable names, never values.
- *gh's active account* (`connection_github_active_account`) is read with `gh config get --host <host> user`. That reads gh's configuration and contacts no one. A token variable in the environment is named, never its value.
- `src/git/githubCli.ts` is the one way Glyph's code runs gh for itself. The review's status and checks, Issues and the CLI check use it; none of Glyph's own GitHub requests go through `shell_run_command` now. *Open GitHub* still runs gh in the terminal (see *Outside this work*).

**Source Control.** A line under the upstream reads "GitHub as fixture-work · assigned", "· default for clients" or "· gh’s active account, not assigned". When a push would sign in as someone else, "pushes as fixture-personal" follows in the warning colour. The line opens the choice:
- *The accounts.* One button per account Glyph knows on the repository's host, tagged "gh’s active account" or with the last check's problem. *No assignment* says what it falls back to.
- *The workspace default*, for a repository inside the workspace folder.
- How a push signs in, any mismatch, and what to do about it. Glyph itself does not change how Git signs in.
- "This changes only Glyph’s own GitHub requests for this repository. The commit author, how Git pushes, gh’s active account and other repositories stay as they are."
- *Manage GitHub accounts in Settings…*.
- *When gh cannot do it.* With gh missing, or older than 2.40, the choice says why and the account buttons are unavailable. Nothing is assigned that gh cannot honour.
- Escape closes the choice and returns to the line.
- *Commit identity details* (§10) gain two rows, *GitHub* and *Pushes*, and the button *Change the author for this repository…*.
- *When it reads.* Identities are read with the repository, on opening, after a commit attempt and before a push or publish. Never on the 10-second refresh.

**Who a push signs in as.** This is worked out from the push remote's address and the credential helpers Git would ask for it, following Git's rules:
- every `credential.helper` and matching `credential.<url>.helper`, in config order;
- an empty value clears the helpers before it;
- URLs match by scheme, by host with `*` labels, by port with the default dropped, by user, and by path prefix at a `/`.

The answer is one of:
- gh's helper, which signs in as gh's active account, or with a token from the environment;
- another helper, named for the usual ones ("the macOS keychain (osxkeychain)", "Git Credential Manager"), with the user name Git would send when it knows one;
- a password or token in the address, reported as present and never shown;
- no helper, so Git would ask;
- SSH, with "Glyph cannot tell which GitHub account a key belongs to".

A helper that is a command is shown as "a credential helper command in Git config", never its text.

**Pushing and publishing.**
- *The push question* (§8) also asks when a push would sign in as someone other than the assigned account: "Push 2 commits to origin/feature as fixture-personal? This push signs in as fixture-personal, gh’s active account, not as fixture-work (assigned to this repository)."
  - It offers *Push as fixture-personal*, *Choose the account…* and *Cancel*.
  - With an important branch as well, one question covers both.
- *When confirmed*, the account is checked again. If it changed, Glyph asks again instead of pushing.
- *If the account cannot be checked*, nothing is pushed: "Glyph could not check origin/feature before pushing: …".
- *The publish review* (§8) shows how the publish signs in and any mismatch. Its checkbox then reads "I reviewed the remote, destination and the account it signs in as." Just before publishing it checks again, and stops if what it showed has changed.
- *When Glyph asks.* A mismatch is asked about only when an account is assigned, or a default applies, and only when Glyph can tell:
  - with gh's helper: gh's active account differs, is unknown, or gh would use a token from the environment;
  - with another helper: Git would send a known user name that differs.
  - SSH, and helpers whose user Glyph cannot know, are described without asking.
- Making a push sign in as another account is left to the person: `gh auth switch`, or the repository's remote or credential settings in a terminal.

**Settings → Connections → GitHub.** The row's detail now reads "Glyph uses the GitHub CLI’s own accounts and keeps no tokens. Each repository can use its own account, chosen in Source Control; Glyph never switches gh’s active account."
- *Show accounts* (then *Check again*) runs `gh auth status`, which checks the accounts with GitHub, on request only.
  - Each account shows its label field, "Active in gh", a failed sign-in, "Not listed by gh at the last check" and "Used by 2 repositories and 1 workspace".
  - New accounts are added; none is ever assigned by a check.
- *Add an account…* explains first: "When it finishes, gh makes the new account its active account for every program on this computer."
  - It has a Host field (github.com by default), *Type gh auth login in the terminal…*, *Copy the command* and *Cancel*.
  - The command goes into the active local terminal at an idle prompt, never into SSH, and is never run (`stageLocalToolCommand`).
  - If it cannot be typed, the error offers *Copy the command*.
  - The previous active account is noted only once the command was typed or copied.
- *Switching back.* After the next check, if gh's active account changed, Glyph offers *Make fixture-personal active again…* (typing `gh auth switch --hostname github.com --user fixture-personal`) or *Keep fixture-new active*.
- *Remove from Glyph…* asks in a focused group. Glyph forgets the account and its label, and its assignments and defaults go back to their fallback. "The GitHub CLI keeps its sign-in, and nothing outside Glyph changes."
  - Glyph then offers *Type gh auth logout in the terminal…* or *Keep it in gh*. The note says that signs it out of gh for every program, and does not revoke the token on GitHub.
  - Removed accounts that gh still lists have *Use in Glyph again*.
- *Workspace default.* A default for the open workspace is chosen per host.
- *Old gh.* With gh older than 2.40, the row says it keeps one account per host, and nothing can be assigned.
- The commands Glyph types are exactly `gh auth login --hostname H`, and `gh auth switch|logout --hostname H --user L`. H and L are checked by the runner's rules, so neither can carry a shell character or an option.

**The Command Center.** Three rows, all under Git. "This repository" means the one Source Control shows.
- *Show repository identity* opens Source Control with the details open. It was *Show Git commit identity* (§10). The id is the same, and "commit identity" still finds it.
- *Switch GitHub account for this repository…* opens Source Control with the account choice open.
- *Change Git commit identity…* opens the details with the author form (§10).

**The Context Bar.** The ··· menu's Git section gains a row for the terminal's repository: "GitHub as fixture-work" over "assigned · pushes as fixture-personal".
- It is read when the menu opens, never on the bar's refresh, and only for a local terminal in a repository with a GitHub remote.
- A failed read shows nothing.
- Choosing the row opens Source Control's choice for that repository only. The request names the repository's top folder:
  - While Source Control shows the workspace's list (§11), the request waits; opening that repository answers it.
  - If Source Control shows another repository, nothing opens and nothing changes, and it says so: "The terminal is in api, but Source Control shows web, so nothing was opened or changed. Go back to the repositories in w and open api to choose its account." Outside the workspace, the hint says to open the repository as the workspace. Two repositories with the same name are told apart by their paths.

**Reviews and Issues.** The review (§7) says "Reads as fixture-work, assigned to this repository." before "Only review metadata and checks are read…". Issues says "Read as …". When GitHub refuses an assigned account, the error names it and says where to check it.

**Tests** (mocked gh and Git unless noted; fixture accounts only):
- `connections.rs` (11 new; 15 in the module). A fake runner is injected, so no test starts gh. It covers:
  - `gh auth status` from gh 2.40 and from earlier versions, never keeping a file path;
  - running as the chosen account, with its token in that process only;
  - no fall back when a token cannot be read: no sign-in, an old gh, broken output, a timeout, a failure to start;
  - Enterprise Server's variable;
  - gh's own choice when there is no account;
  - the refusals, and accounts it cannot name;
  - the time bounds;
  - token shapes and the exact token hidden, in output and in errors;
  - gh's active account read locally, and an environment token named.
- `accountAssignments.test.ts` (15):
  - what a check adds and keeps, assigning nothing;
  - logins without case;
  - labels;
  - removal, with its assignments and defaults, and no return on the next check;
  - assigning only a known account on the repository's host, one repository at a time;
  - keying by shared Git folder and remote;
  - the closest workspace default, then gh's active account, and an environment token;
  - storage: read back defensively, capped, and followed from another window.
- `repositoryIdentities.test.ts` (36):
  - GitHub remotes. Schemes, `host:path` addresses, ports, `ssh.github.com`, and an Enterprise host by a known account. No GitHub repository is invented for an SSH alias, another host, a look-alike host, `..` or a query.
  - The key remote.
  - Git's credential-helper rules: order, the empty reset, URL matching and the user name. Helpers are described without their text.
  - Who a push signs in as, and the mismatches, in words that never include a token.
  - Reading: all of it local; unknown when it cannot be read; an error when Git fails.
  - The check before a push or publish: everything read again, a workspace default on the push's own host only, and a question that still holds told apart from one that changed.
- `githubCli.test.ts` (5):
  - the runner's arguments, with nothing but the account's host and login;
  - its refusals passed on;
  - the assignment, the default, or gh's own choice;
  - no fall back when Git fails.
- `identityRequests.test.ts` (2): a Command Center request is handed over once; a Context Bar request waits for a repository.
- `stageGitHubCommand.test.ts` (2): only gh's own three commands, for a host and login it can name, typed through the shared writer.
- `connectionModel.test.ts` (+4): host and login rules, logins without case and labels, gh 2.40, and the active account (mocked).
- `client.test.ts` (+2): issues listed as the assigned account, and the CLI check through the runner.
- `review.test.ts` (+3): every request as the assigned account, looked up once; no request when the lookup fails; the assigned account named when GitHub refuses it.
- `SourceControlPanel.test.tsx` (+9):
  - the line, and nothing without a GitHub remote;
  - assigning and unassigning, changing nothing else;
  - the push question about the account, and asking again;
  - one question for an important branch and an account;
  - no push when the account cannot be checked;
  - an old or a missing gh;
  - the Command Center's requests;
  - the Context Bar's request when another repository is shown, and while the workspace's list shows.
- `CommitIdentityLine.test.tsx` (+1): the details' rows.
- `RepositoryActions.test.tsx` (+2): the publish review's sign-in, and the check just before publishing.
- `GitReviewPanel.test.tsx` (+1): "Reads as".
- `ConnectionsFile.test.tsx` (+6):
  - accounts and labels remembered, with no check on its own;
  - adding with gh's own sign-in and the offer to switch back, every native call a read;
  - removal in Glyph only, with gh's sign-out typed;
  - the copy fallback, and a host that is not one;
  - an old gh;
  - the workspace default.
- `TerminalBottomBar.test.tsx` (+2):
  - the row read on opening only, with its request naming the repository;
  - nothing without a GitHub remote, after a failed read, or in a remote terminal.

All 309 tests in these 14 files pass, as do the module's 15 Rust tests. `tsc --noEmit -p .` and `cargo check` are clean.

**Mutation checks: 37, each caught by a failing test.** Each broke one safety rule. The file was backed up first, then restored and compared byte for byte (`cmp`).
- TypeScript (25):
  - the account's host, or an account Glyph does not know, accepted for an assignment;
  - removing an account kept its assignments, or its defaults;
  - a check adding back an account removed in Glyph;
  - a stale assignment used;
  - a workspace default covering a folder whose name only begins the same;
  - an environment token hidden behind a login;
  - a label keeping bidirectional characters;
  - a helper command shown;
  - gh's helper, or an environment token, not reported as a mismatch;
  - the request account falling back when Git fails;
  - a push not failing closed, not asking about the account, or not asking again;
  - a publish not checked again;
  - the Context Bar's request opening another repository's choice, not waiting for one, read on every refresh, or naming no repository;
  - an old gh still assigning;
  - host or login unchecked in the typed commands;
  - the previous active account noted before the command was typed.
- Rust (12):
  - falling back when no token can be read;
  - running an unlisted command;
  - allowing `--web`, or combined short options;
  - token shapes, or the exact token, kept in output, or in an error;
  - the other token variables, or the Git repository variables, inherited;
  - no upper time limit;
  - reading a token for an account it cannot name;
  - the debug description printing values.
- One survived at first: a Rust error from the command that was given the token was not scrubbed. No test gave the runner such an error, so one was added.
- Two had no test when the run was planned, so tests were added before it ran: an old gh still assigning in Source Control, and the previous account noted before a failed typing.

**Verified only by tests.** Everything in this section. There was no app build or launch and no sandbox. No real gh ran beyond `--version` and `--help`, no credential store was read, nothing contacted GitHub, and no real account was used.

**Native steps for the lead** (sandbox build). Put this fake `gh` first on the PATH of both the app and the sandbox's shell, and check with `command -v gh` in the sandbox terminal before pressing Return on anything Glyph types. Its accounts are on `github.example.invalid`, a host that can never be reached. It contacts no one, keeps its state in `~/.fake-gh`, and logs each call to `~/fake-gh.log` with whether a token variable was set, never its value:

```sh
#!/bin/sh
# A fake gh for Glyph's sandbox (PHASE10B §12). Synthetic accounts on a host
# that can never be reached; no network, no real token. Each call is logged
# with whether a token variable was set, never its value.
log="${FAKE_GH_LOG:-$HOME/fake-gh.log}"
state="$HOME/.fake-gh"
host=github.example.invalid
printf '%s\tGH_TOKEN=%s\tGH_ENTERPRISE_TOKEN=%s\tGH_HOST=%s\tcwd=%s\n' "$*" \
  "${GH_TOKEN:+set}" "${GH_ENTERPRISE_TOKEN:+set}" "${GH_HOST:-}" "$PWD" >> "$log"
[ -f "$state" ] || printf 'active fixture-personal\naccounts fixture-work fixture-personal\n' > "$state"
active=$(sed -n 's/^active //p' "$state"); accounts=$(sed -n 's/^accounts //p' "$state")
save() { printf 'active %s\naccounts %s\n' "$1" "$2" > "$state"; }
user() { while [ $# -gt 0 ]; do [ "$1" = "--user" ] && { echo "$2"; return; }; shift; done; }
case "$1 $2" in
  "--version "*) echo "gh version 2.92.0 (2026-01-01)" ;;
  "auth status")
    echo "$host"
    for login in $accounts; do
      [ "$login" = "$active" ] && on=true || on=false
      printf '  ✓ Logged in to %s account %s (keyring)\n  - Active account: %s\n  - Git operations protocol: https\n  - Token: gho_************************************\n\n' "$host" "$login" "$on"
    done ;;
  "auth token") echo "fixture-not-a-real-token" ;;
  "config get") echo "$active" ;;
  "auth login") save fixture-new "$accounts fixture-new"; echo "fake gh: signed in fixture-new, now active" ;;
  "auth switch") save "$(user "$@")" "$accounts"; echo "fake gh: switched" ;;
  "auth logout") gone=$(user "$@"); save "$active" "$(echo "$accounts" | tr ' ' '\n' | grep -vx "$gone" | tr '\n' ' ')"; echo "fake gh: signed out $gone" ;;
  "issue list"|"pr list"|"pr checks") echo '[]' ;;
  *) echo "fake gh: not handled: $*" >&2; exit 1 ;;
esac
```

1. *Connections.* Open Settings → Connections → GitHub and press *Show accounts*.
   - It should list fixture-work and fixture-personal, with fixture-personal "Active in gh".
   - Label fixture-work "Work".
   - The log should show `auth status` only.
2. *Source Control.* Make a fixture repository whose `origin` is `https://github.example.invalid/team/app.git`, with `credential.helper` set to `!gh auth git-credential` in its own config. Glyph knows accounts on that host after step 1, so it counts as a GitHub host.
   - The line should read "GitHub as fixture-personal · gh’s active account, not assigned".
   - Choose *Work (fixture-work)*. The line should read "· assigned", with "pushes as fixture-personal".
   - The fixture's `.git/config`, the sandbox's global Git config and `~/.fake-gh` should be unchanged (`cmp`).
3. *Requests.* Open Issues. It should say "Read as Work (fixture-work), assigned to this repository."
   - The log should show `auth token --hostname github.example.invalid --user fixture-work` with no token variable set.
   - Then `issue list …`, with `GH_ENTERPRISE_TOKEN=set` and `GH_HOST=github.example.invalid`.
4. *Push review.* Give a branch an upstream `origin/feature` one commit behind it: `git update-ref`, then `git branch --set-upstream-to`. Press *Push*.
   - The question should name fixture-personal, with *Push as fixture-personal* and *Choose the account…*.
   - Press *Cancel*. The host cannot be reached in any case.
   - In *Publish / tracking…*, the review should show the same sign-in and the longer checkbox label.
5. *Command Center.* Run the three rows. Each should open what it names in Source Control.
6. *Context Bar.* In the fixture terminal, open ··· .
   - The GitHub row should match the line.
   - Choose it: Source Control should open the choice for that repository.
   - The note for another repository needs a pinned project root, which has no control now (§11). Tests cover it.
7. *Adding an account.* *Add an account…*: set the Host to `github.example.invalid`, then *Type gh auth login in the terminal…*.
   - The command should wait at the prompt, not run.
   - Press Return. The fake signs in fixture-new and makes it active.
   - *Check again* should offer *Make fixture-personal active again…*, which types `gh auth switch …`.
   - The log should show `auth login` and `auth switch` only after Return in the terminal. Glyph itself runs neither.
8. *Removing an account.* *Remove from Glyph…* on fixture-work.
   - Its assignment should go, and the line should fall back.
   - *Type gh auth logout in the terminal…* should type the command, not run it.
9. *Appearances.* Steps 1, 2, 4 and 6 in Carbon, Graphite, AMOLED Black and Light, with the choice open and the mismatch shown.
10. *Cleanup.* Restore the sandbox config, Git config and PATH, delete the fixtures, `~/.fake-gh` and the log, and confirm byte for byte.

Verification against a real remote and real accounts stays blocked: it needs a real sign-in, which is not authorized.

**Integration by the lead** (fast-forwarded onto design/transformation at `09a65f6`, then these commits):
- `73bd9ba` *Use a chosen GitHub account only for its own host.* `run_gh_as` now refuses, before reading any token, a command that names another host: `--repo`/`-R`/`--repo=` values, `repo view` names, `http(s)` URLs anywhere, `git@`/`ssh:` forms and four-part names (`check_account_host`). gh would otherwise hand the chosen account's token to that host. It also takes `GIT_REPOSITORY_ENV` from `shell.rs` instead of keeping a copy, and adds the Settings window's two grants. 12 mutations, all caught.
- `0dbe5f8` *Show GitHub accounts as gh reports them.* The row's status reads gh's own list ("3 accounts signed in at the last check") instead of its sign-in file, which can be empty when accounts live in the keychain. The account rows align their labels and actions. Source Control's line is read again when accounts on a new host arrive, so it appears without reopening the panel. 3 mutations.
- This commit: Source Control treats a host where gh has an account as GitHub (`providerFromRemote` uses `gitHubHostCheck`), so an Enterprise Server repository gets review status and Issues, as github.com and `*.ghe.com` did; any other custom host still gets neither. The removal question agrees with its count ("the 1 repository that uses it goes back"), and with every account removed from Glyph the list says the GitHub CLI still has them instead of "No accounts are signed in to the GitHub CLI." 5 mutations.
- `072c8c6` (PHASE11 §8) sends `timeoutSecs`, so Glyph's gh and Git requests get the timeouts they ask for.

**Native results** (lead, 2026-12-25; Glyph Dev sandbox, the fake gh above first on both PATHs, checked with `command -v gh`; build `0dbe5f8` for steps 1, 2 and 4–8, this commit's build for 3 and 9; Carbon unless noted):

| Step | Result | Evidence |
|---|---|---|
| 1 Accounts | Both accounts listed, fixture-personal *Active in gh*; the log shows `--version`, then `auth status` only after *Show accounts*. Labelled Work. Found and fixed in `0dbe5f8`: the row said "Not signed in" and the rows were misaligned | `83-github-accounts-four-appearances.png` |
| 2 Assignment | "GitHub as fixture-personal · gh’s active account, not assigned"; after choosing Work, "GitHub as Work (fixture-work) · assigned · pushes as fixture-personal", with the mismatch explained. The fixture's `.git/config`, the global Git config and `~/.fake-gh` were unchanged (SHA-256). Found and fixed in `0dbe5f8`: the line appeared only after the panel was reopened | `84-repository-account-choice-four-appearances.png` |
| 3 Requests | Before this commit neither Issues nor review status was offered for `github.example.invalid`. After it, Issues reads "Read as Work (fixture-work), assigned to this repository." The log shows `auth token --hostname github.example.invalid --user fixture-work` with no token variable set, then `issue list …` with `GH_ENTERPRISE_TOKEN=set` and `GH_HOST=github.example.invalid`. *Load review status* used the same account and ran `pr view --repo github.example.invalid/team/app …` with the same variables; the fake does not implement `pr view`, so the panel showed its load error | `87-enterprise-issues-read-as-work.png` |
| 4 Push review | "Push 1 commit to origin/feature as fixture-personal? …" with *Push as fixture-personal*, *Choose the account…* and *Cancel*. Cancelled; the branch stayed one ahead. *Publish / tracking…* showed the same sign-in and the longer checkbox label | `85-push-question-four-appearances.png` |
| 5 Command Center | The three rows opened identity details, the account choice and the Name/Email form | — |
| 6 Context Bar | The ··· menu's row matched the line; choosing it opened the choice. Only a local `config get` ran | `86-context-bar-account-four-appearances.png` |
| 7 Adding an account | *Type gh auth login in the terminal…* typed `gh auth login --hostname github.example.invalid`, which waited at the prompt. After Return the fake signed in fixture-new; *Check again* offered *Make fixture-personal active again…* and *Keep fixture-new active*. That typed `gh auth switch --hostname github.example.invalid --user fixture-personal`, not run; after Return fixture-personal was active again. The log shows `auth login` and `auth switch` only after each Return | `88-sign-in-typed-not-run.png`, `89-new-account-switch-back-offer.png` |
| 8 Removing an account | The question named fixture-work and its repository. After *Remove from Glyph* the line fell back to "gh’s active account, not assigned", gh kept the sign-in, and *Type gh auth logout in the terminal…* typed `gh auth logout --hostname github.example.invalid --user fixture-work` without running it (it was cleared at the prompt). Found and fixed in this commit: the question's agreement, and the empty list's wording | `90-removed-from-glyph-logout-offer.png` |
| 9 Appearances | Steps 1, 2, 4 and 6 in Carbon, Graphite, AMOLED Black and Light, with the choice open and the mismatch shown | `83`–`86` |
| 10 Cleanup | The fixture accounts were removed in Glyph (their names stay only in its removed list), the terminal went back to relay, the sandbox's `.zshrc`, Git config and settings were restored and matched their originals byte for byte, and the fake gh, its state, its log and the fixture repository were deleted | — |

One driving slip is recorded: the first *Add an account…* attempt appended the host to the field's prefilled `github.com`, because the driver could not select that text. Glyph typed `gh auth login --hostname github.comgithub.example.invalid` at the prompt, not run; it was cleared with Ctrl+U, and the log shows only Glyph's local `config get` for that host.

**Not built, and why:**
- *Making Glyph's Push sign in as the assigned account.* Push stays Git's own transport, as the brief allows. Glyph says when the two differ and how to change it. A follow-up could run Glyph's Push with gh's helper as the assigned account (`credential.helper` and `GH_TOKEN` for that one process), behind the same question.
- *One Command Center row per account* ("Use fixture-work for this repository"). The palette does not know which repository is "this" without reading Git. One row opens the choice instead.
- *Guessing an account from the commit address or the remote's owner.* Roadmap §5b: never infer authentication.

**Known limits:**
- SSH host aliases are not resolved: Glyph reads no SSH config. A remote such as `work-gh:team/app` is not recognised as GitHub, so its requests are gh's own choice, and the choice says why.
- A workspace path through a link (for example `/tmp` on macOS) may not match the top folder Git reports, so a workspace default may not apply there.
- While a gh command runs, its `GH_TOKEN` is visible to other processes of the same user, as with any environment variable.
- Issues reads the host from the key remote; gh picks its own remote for `gh issue list`. They differ only when the repository has remotes on two GitHub hosts.
- gh's active account comes from gh's `user` setting for the host. A gh that stops writing it reads as "unknown", and the push question then says so.
- gh's Git helper declines to answer when Git sends a user name other than gh's active account, so a push can fail rather than sign in as someone else. Glyph's description does not predict that case.
- *Type … in the terminal* needs a terminal in the same window. From the separate Settings window (`?view=settings`) the typing fails, and the copy fallback is offered.
- Source Control's account line truncates its source ("assigned", "default for clients") at the default sidebar width; the full text is in the choice it opens.
- Connections has two *Check again* buttons, for coding agents and for GitHub, with the same accessible name.
- *Add an account…* stays open after a sign-in until *Cancel*.
- A failed review-status request shows one generic message, whatever gh reported.

**Outside this work** (files this worker does not own; changes for the lead):
- `src-tauri/src/shell.rs`: make the Git repository variable list (`GIT_REPOSITORY_ENV`/`isolate_git_environment`) `pub(crate)`. `connections.rs` then need not keep a copy.
- `shell_run_command` callers pass `timeout_secs`, which Tauri ignores; it should be `timeoutSecs`. They are `gitOutput` in `src/git/client.ts` (only that file's gh functions were this work's), `src/docker/client.ts`, `src/plugins/loader.ts`, `src/workspace/store.ts`, `src/kubernetes/client.ts` and `src/kubernetes/namespaceAccess.ts`.
- `src/github-issues/GithubIssuesDialog.tsx` (*Open GitHub*) runs gh in the terminal as gh's active account. It could say so, or name the assigned account.
- A Settings search entry for GitHub accounts in `src/settings/settingsSearch.ts`: "GitHub accounts", keywords "github account gh login assign repository default workspace", opening `connection.github`.
- ACCEPTANCE.md, ENGINEERING_ROADMAP.md and §10 above name *Show Git commit identity*; it is now *Show repository identity*.
- The Settings window's grants (`src-tauri/capabilities/settings-commands.json`) need two more: `allow-connection-github-active-account` and `allow-connection-gh-run`. `src/windowCommands.test.ts` keeps them equal to what that window's code can reach, and fails on this branch until they are added.
  - The first is Settings → Connections reading gh's active account before typing `gh auth login`.
  - The second is reached through `src/git/client.ts`, which imports `githubCli.ts` for the CLI check and Issues. Settings reaches `client.ts` through `commitIdentity.ts`. It already holds `shell_run_command`, which allows more.

**Next.** Native verification is done (above). The follow-ups stay open: Glyph's Push as the assigned account, *Open GitHub* naming the account, and the Settings search entry.

## 13. Pull requests: a native review workspace (stage 1, reading)

The operator's brief of 2026-12-24 asks for a native pull request and code review experience. It must extend `GitReviewPanel`, Source Control, the provider integration and the account architecture of §12, and it must not be a second Git client. This first stage reads. It publishes nothing. The review actions come in stage 2, after the decision below.

**Audit** (against the brief, before this section):

| The brief asks for | What existed | Now |
|---|---|---|
| Browse and filter pull requests: open, draft, closed, merged; created by me, awaiting my review, assigned | Nothing in the app. The branch review (`GitReviewPanel`) showed only the current branch's pull request, on request | Done: a list with both filters |
| Direct access from Source Control and the Command Center | Source Control's *Pull / merge request…* only | Done: Source Control's *Pull requests…*; *Open in Glyph* in the branch review; four Command Center rows |
| The workspace: description and metadata, branches, changed files, unified and side-by-side diffs, commits, checks with failure details, reviewers and review status, discussion, mergeability and branch protection | The branch review's number, title, state, branches, decision, description and checks | Done, reading. Conversations on lines of the code are read too (§17) |
| Actual provider data, with stale, unavailable and verified information told apart | The branch review said when checks could not be loaded | Done: each part says when it was read, an old read says it may be out of date, and a part GitHub did not return is "unavailable", never "none" |
| Review actions: comments, inline comments, approve, request changes, replies, resolving conversations, creating regular and draft pull requests, requesting reviewers, merging | None. *Prepare pull request ↗* opens GitHub's own form in the browser | Comments, approving, requesting changes, requesting reviewers and merging: done (§14), against a mocked provider. Creating regular and draft pull requests: done (§15), against a mocked provider. Comments on a line, replies and resolving conversations: done (§17), against a mocked provider |
| AI-assisted review bound to files, lines and the reviewed commit | *Review with AI…* reviews the local branch against its fetched base (§7) | Built 2026-12-31: *Review with AI…* in the pull request reviews the head that was read, fetched and checked, and a finding can be drafted as a comment on its line (§18) |
| Check out and test a pull request in an isolated worktree | Worktrees (§4) | Done (§16): at the head that was read, with Git's hooks off, and untrusted for language servers before its files exist |
| Reuse Connections and the Identity Manager; least privilege; one review architecture for GitLab too | §12's runner and accounts | Done: the same runner and accounts; a provider adapter the workspace reads through |

**Code:**
- `src/git/pullRequests.ts`: the provider-neutral model, the adapter registry and the untrusted-text helpers. It also holds the read-age, stale and merge wording.
- `src/git/githubPullRequests.ts`: the GitHub adapter, through gh.
- `src/git/diffFiles.ts`: one diff split into its files, Git's quoted paths, and the side-by-side rows. `GitDiffView` gains `layout="split"` and `actions`.
- `src/git/useProviderRead.ts`: one read, made when asked.
- `src/git/PullRequestsPanel.tsx`, `PullRequestView.tsx` and `PullRequests.css`: the workspace.
- `src/git/pullRequestRequests.ts`: requests from the Command Center and Source Control. They wait until the workspace takes them, as identity requests do (§12).
- The shell: a *Pull requests* workspace layer beside Issues (`WorkspacePanels`, `App.tsx`, the title bar's breadcrumb, `SidebarHost`).

**What it reads.** Every request is a command §12's runner already allows: `pr list`, `pr view`, `pr checks` and `pr diff`. Each names the repository with `--repo HOST/OWNER/REPO` and runs as the repository's effective account (§12). There is no new native command and no new grant.
- *The list:* `gh pr list --state open|closed|merged|all --limit N --json …`.
  - *Draft* adds `--draft`.
  - *Created by me* adds `--author @me`, and *Assigned to me* adds `--assignee @me`.
  - *Needs my review* adds `--search review-requested:@me`, with the qualifier as GitHub defines it.
  - GitHub resolves `@me` to the account the request runs as, and the workspace names that account.
  - One more row than is shown is asked for, so the list knows whether there are more. *Load 30 more* goes up to 300.
- *A pull request's page:* one `gh pr view N --json …`, with its metadata, files, commits, review requests, reviews and comments. If GitHub refuses the whole page, or it is too long, the page is read again without its sections, and they are shown as unavailable.
- *Its checks:* `gh pr checks N --json name,state,bucket,description,link,workflow,startedAt,completedAt`, then the same with `--required`, to know which ones the base branch requires.
  - gh's own sentence "no checks reported…" means there are none. Any other failure is an error, never "no checks".
  - If the required ones cannot be read, the tab says so and marks none as required.
- *Its changes:* `gh pr diff N --color never`, read the first time *Files* is shown.
- *When reads happen:* on opening the workspace, on choosing a filter, *Load more* or a pull request, on first showing *Files*, and on Refresh. There is no timer, and a hidden workspace reads nothing.
- The JSON shapes are those of gh 2.92.0, from its `--help` and its source at that tag. Each field is checked on its own:
  - a malformed field becomes unavailable;
  - a row without its number, title, state or branches makes the whole answer refused;
  - an answer about another pull request than the one asked for is refused.

**Provider text is untrusted.**
- Titles, branches, labels, descriptions, comments, check names and commit subjects lose control, zero-width and bidirectional formatting characters: each becomes U+FFFD (�). They are bounded in length.
- A description or a comment is plain text: no Markdown, no HTML, no images, and no link is followed.
- Links open only when clicked, in the browser:
  - the pull request's page only if it is this repository's `/pull/N` on its host;
  - a comment's link only on that page, with its anchor;
  - a check's *Details* link on any https host without credentials, with the host named on the button.
- Paths in a diff are shown with `displayEntryName`. Nothing opens, writes or runs them.
- A commit's author is a login, or else the name in the commit. The address is never kept.

**Stale, unavailable, verified:**
- Each part says when it was read. After five minutes it adds "It may be out of date", in the warning colour.
- A refresh that fails keeps the earlier read on screen, with "Could not read … again, so what is shown is an earlier read". A failure never looks like an empty list.
- A part GitHub did not return is "Unavailable", never "none". This happens, for example, when the account may not read a pull request's reviews.
- Merging repeats only what GitHub reports (`mergeable` and `mergeStateStatus`):
  - "Blocked by the repository's rules" does not claim which rule;
  - "unknown" stays unknown.
- The changes carry the head commit named by the page they were read with. When a later read of the page names another head, *Files* says the changes were read at the earlier commit.

**Use:**
- Two panes when the workspace is at least 760 px wide. Below that it shows one pane at a time, with *Back to the list*.
- The rows move with ↑ and ↓. The tabs follow the ARIA tabs pattern (arrows, Home and End), and each filter is a radio group.
- *Filter what is loaded* searches the rows already read. It asks GitHub nothing, and says so.
- The filter is kept for each repository for the session.
- A numbered request (*Open in Glyph*) opens only in the repository it came from. A request for another one is refused, with a note.
- The CORE tokens give each appearance its own surfaces. GitLab repositories get the website instead (*Open merge requests ↗*). The adapter interface is where a GitLab adapter would go.

**Tests** (mocked provider). The adapter and the workspace are real. The native runner's answers are the JSON gh 2.92.0 writes. No gh ran, nothing reached GitHub, and no account was used.
- `pullRequests.test.ts` (10): hidden characters, bounds, logins, times, links, read age, the merge and state wording, and when a check's state adds to its bucket.
- `githubPullRequests.test.ts` (15):
  - the exact arguments for each filter, and the account;
  - field-by-field validation, cut-short sections and the fallback page;
  - failures in Glyph's words, with gh's own line shown as text;
  - checks and the required ones, the diff, and cancelling.
- `diffFiles.test.ts` (6):
  - files split out of hunks whose lines look like headers (a removed `-- a/x` reads `--- a/x`);
  - renames, copies, deletions, modes and binaries;
  - quoted and octal-escaped paths, and the side-by-side rows.
- `PullRequestsPanel.test.tsx` (17), the workspace end to end:
  - reads only when shown, and each filter;
  - the earlier read kept with its error, and unavailable parts;
  - checks and changes read only when asked for, and the moved head;
  - Command Center requests, staleness, the keyboard, forks, GitLab, and a folder that is not a repository;
  - the listed row kept in the header while the page is read or cannot be, and check states only when they add to the label.
- One test each in `GitDiffView`, `SourceControlPanel` and `GitReviewPanel` (the side-by-side layout and the two entry points); one assertion in `AppHeader`.
- Added after the native run: `SourceControlPanel` reads the provider again when Glyph learns or forgets an account's host; `GitReviewPanel` shows a check's state only when it adds to its bucket; `SidebarHost` hands Source Control's request to the app whole.

**Mutation checks:** 63, all caught (57, then 6 for the fixes from the native run). Three survived at first, and tests were added for them:
- gh's exit code 4 alone ("authentication required");
- a failure message that only contains "no checks";
- a side-by-side diff whose hunk could be staged.

**Not built, and why:**
- *Review actions, requesting reviewers and merging:* built in §14, with the plan made here. Creating pull requests is built in §15.
- *Real-remote verification* needs an authorized test account, which is not available. Stage 2 was built and verified against a mocked provider and a fake gh, as the roadmap allows ("Mocked-provider tests and local fixture repositories stand in, and are labelled as such"); real-remote verification stays open (§14).
- *Inline review comments and conversations:* built in §17. `gh pr view --json` has no review threads, and the runner refuses `api`, which can also call any mutation, so §17 reads them through a native command with one fixed query, as planned here.
- *Checking out a pull request in an isolated worktree (stage 2).* §4's worktrees, with the head fetched from `pull/N/head`. It never runs the pull request's code. Opening the worktree follows workspace trust, so language servers do not start there on their own.
- *AI review of a pull request's head commit:* built in §18.
- *GitLab merge requests:* no adapter; the website is offered.

**Known limits:**
- `gh pr diff` does not say which commit it diffed. The changes carry the head the page named when they were read. A push between the two reads shows only at the next read of the page, as changes read at the older commit.
- `review-requested:@me` goes through GitHub search, which can trail a new request.
- gh 2.92 leaves bot reviewers out of `reviewRequests`, so they are not shown.
- gh reads the first 100 files, commits, reviews and comments. Beyond that the workspace says it was cut short. The list stops at 300.
- If gh rewords "no checks reported", *Checks* shows an error instead of "none". That is the conservative side.
- Opening a pull request costs three gh requests (the page, its checks, the required checks), and the list one.
- The workspace stays open behind other tabs and keeps its reads. Coming back shows the earlier read with its age, and after five minutes says it may be out of date; *Refresh* reads again. Closing the workspace drops the reads.

**Native verification** (lead, 2026-12-30). The setup:
- the Glyph Dev sandbox, with §12's fake gh first on the login shell's PATH;
- the fake also answers `pr list|view|checks|diff` for `github.example.invalid/team/app`, from synthetic JSON. There are eight pull requests, #41–#48: a bot's, a closed one, a merged one, #45 with hidden characters in its title and branch, a `<script>` description and an invalid label colour, a fork's, #47 whose files and reviews the fake refuses, and a draft;
- Work (fixture-work) assigned to the repository;
- four builds, the fourth with every fix below. Images 91–94 and 96 come from the third, which lacked only the check states in Source Control's panel and the Settings label, neither of which they show. 95 and 97 come from the fourth;
- Carbon unless noted.

| Step | Result | Evidence |
|---|---|---|
| 1 Opening | From the Command Center: "Reads as Work (fixture-work), assigned to this repository." and "6 open pull requests · read just now". The log shows `auth token --hostname github.example.invalid --user fixture-work` with no token variable set, then one `pr list --repo github.example.invalid/team/app --state open --limit 31 …` with `GH_ENTERPRISE_TOKEN` and `GH_HOST` set. Source Control's *Pull requests…* does the same. *This branch’s pull request…* → *Load review status* → *Open in Glyph* opens the workspace with #42 selected, and reads its page, its checks twice and the list. Found and fixed: *Pull requests…* was missing until the branch changed, and *Open in Glyph* did nothing | `91-pull-requests-list-and-overview-four-appearances.png`, `97-source-control-opens-pull-request-four-appearances.png` |
| 2 Filters | Each filter sent exactly its arguments, each after its own token read: `--state open --draft`, `--state merged`, `--state closed`, `--state all`, `--author @me`, `--search review-requested:@me`, `--assignee @me` | — |
| 3 A pull request | Opening #42 ran `pr view 42`, `pr checks 42` and `pr checks 42 --required`, and no `pr diff` until *Files*, which ran `pr diff 42 --color never`. Switching tabs ran nothing. Overview: Merge "Blocked by the repository’s rules…", Review, Requested "reviewer-a, team team/reviewers", Checks "1 failed · 1 running · 2 passed · 1 skipped · 1 required failing", Changes "6 files · +25 −5", Head, Assigned, Milestone, Labels, and the description as plain text | `91-pull-requests-list-and-overview-four-appearances.png` |
| 4 Untrusted text | #45's bidirectional, zero-width and bell characters show as � in the title, the branch and the description. `<script>`, `<img onerror>` and a `javascript:` link stay text, and the invalid label colour is dropped. *Checks* reads "None reported" after one `pr checks` and no `--required`. *Discussion* shows `<b>not bold</b>` as text | `92-pull-request-untrusted-text-four-appearances.png` |
| 5 Unavailable, failed, stale | #47 says "GitHub did not return this pull request’s files, commits, reviews and comments, so they are shown as unavailable.", quotes gh, shows Requested as *Unavailable* and keeps the page's file count. A list refresh that fails (HTTP 502) keeps the earlier list, says it is an earlier read, quotes gh and offers *Try again*. A page that fails keeps the listed row in its header, with the error and *Try again*. A list read more than five minutes ago says so in orange (`91` and `96`, in the last three appearances) | `94-pull-request-unavailable-parts-four-appearances.png`, `95-pull-requests-failed-refresh-and-page.png` |
| 6 Layout | Side by side at 1440 px. At 1000 px one pane with *Back*; *Back* shows the list at full width, and ↓ moves #42 → #47 → #46 without reading | `93-pull-request-side-by-side-four-appearances.png`, `96-pull-requests-narrow-window-four-appearances.png` |
| 7 Appearances | Steps 1 and 3–6 in Carbon, Graphite, AMOLED Black and Light | `91`–`94`, `96`, `97` |
| Other states | Draft, fork ("from contrib-fork, maintainers can push to it"), bot author, merged ("by fixture-personal 2 d ago") and closed ("Closed without merging.") | — |
| Cleanup | fixture-work was removed in Glyph, with no gh call; its name stays only in the removed list. The terminal went back to relay. The sandbox's `.zshrc` and settings were restored. They and its Git config matched their originals byte for byte, also after a relaunch. The fake gh, its folder, state, data and log, and the fixture repository were deleted. The relaunch matched the morning's: relay, behind the welcome | — |

**Found natively, and fixed:**
1. *Source Control offered no Pull requests… for the Enterprise host until the branch changed.* The provider was read before Glyph's account list had the host, and only when the branch changed. It is now also read when the hosts of Glyph's accounts change, but not when a label does.
2. *Side by side overlapped after the window narrowed.* WebKit kept the rows' grid heights from the wide layout when the container query changed the width. Wrapped lines then overlapped the next row, and widening left rows too tall. The rows are now flex rows. `design/phase10b/split-rows/` measures this in WebKit with the live CSS: no overlapping and no too-tall rows, against two of each before.
3. *A page that could not be read showed "#42 Unavailable".* The header keeps the listed row (title, state, author, branches, *Open on GitHub*) while the page is read and when it fails.
4. *"1 files", and no count when the file list was unavailable.* The plural is right, and the count comes from the page's `changedFiles` when the list is unavailable.
5. *The note on unavailable parts blamed the account.* The page itself was readable, so the refusal is not about access. The note now says what was not returned and quotes gh.
6. *"Failed (failure)".* A check's state shows only when it adds to its bucket, as in "Failed (timed out)". Source Control's panel follows the same rule (`checkStateDetail`).
7. *Open in Glyph did nothing.* The app passed a wrapper that dropped the request. It now passes the request on.

Also found: the Settings alert read "Unsaved changes in Appearance Studio changes." The draft's label is now "Appearance Studio".

**Nits, not changed:**
- The review panel's `gh --version` runs with the token variable set, because §12's runner gives every command the account. `--version` makes no request.
- Links in comments are read but not shown; *Open on GitHub* opens the page.
- Opening Settings activates the app, which moves its window to the main display.

## 14. Pull requests: review actions (stage 2, publishing)

Built by the lead on 2026-12-30 against a mocked provider and a fake gh, labelled as such. No authorized test account exists, and the roadmap allows mocks in that case. It is security-sensitive: it is Glyph's first way to change GitHub.

**What a person can do** on an open pull request's page:
- *Review…* in the header, or *Comment…* in Discussion: comment; approve, with an optional comment; or request changes, with a comment.
- *Merge…* in the Merge row. It is offered only when GitHub reports the pull request can merge now: clean, unstable or with hooks. Never when it is blocked, behind, conflicting or a draft. Only the methods the repository allows are offered, with the account's usual method chosen first.
- *Request…* in the Requested row: reviews from up to 15 logins or org/team names.

**How it publishes** (`connection_gh_pr_act` in `connections.rs`; `PullRequestComposer.tsx`):
- **Three steps, every time.** The person writes or chooses. Then they read a confirmation: the account and its host, the repository, the number and title, the head commit, and the exact text. Then they press the button that names the action (*Publish comment*, *Approve*, *Squash and merge*…).
  - *Continue…* publishes nothing.
  - Focus lands on the confirmation, not on the button, so a second Return publishes nothing.
  - Escape goes back one step.
- **A named account.** It is the account assigned to the repository or its workspace, or else gh's active account, by its login. When gh would use a token from the environment Glyph started in, Glyph cannot say whose it is, so it offers nothing.
- **Typed fields, never gh arguments.** The command takes the account, `OWNER/NAME`, the number, the head commit and one action: comment, approve, request changes, merge with a method, or reviewers. From these it builds one of:
  - `pr comment`;
  - `pr review --approve|--request-changes`;
  - `pr merge --merge|--squash|--rebase --match-head-commit HEAD`;
  - `pr edit --add-reviewer`.

  Each names the repository with `--repo HOST/OWNER/NAME`. The text is one `--body=` argument, so no part of it reads as an option. The command never passes `--admin`, `--auto` or `--delete-branch`, and gh's generic `api` stays refused.
- **The token.** It is read from gh's store, as for §12's reads, and goes only to the two gh processes the command runs. Both start in `/` (the temporary folder on Windows), outside any repository. So gh neither reads nor changes the local checkout, and no Git hook runs with the token.
- **The head commit.** The command first reads the pull request again, as the same account. It publishes nothing, and says why, when:
  - the pull request is merged or closed;
  - its head is no longer the commit the person confirmed;
  - it cannot be read.

  A merge also asks GitHub itself to refuse any other head. The confirmed head is the one at which the person read the changes in *Files*, or else the page's.
- **Outcomes.**
  - Accepted: a note says so, and the page, its checks and the list are read again.
  - Refused: an exit other than 0 shows gh's words and says nothing was published.
  - Unknown: a timeout, no exit code, a server error (HTTP 5xx) or a broken connection. Glyph says it cannot tell whether GitHub published it and to check before trying again, so nothing is published twice. Then it reads the page again.
- **Only the main window can call it.** Only the pull request adapter calls the command, and Settings does not load the adapter, so only the main window's grant includes it (`windowCommands.test.ts`).
- **What is offered.** The repository's rules are read as the account that would publish (`repo view --json viewerPermission,…,isArchived`).
  - Merging needs write, maintain or admin access.
  - Requesting reviews needs triage access or more.
  - An archived repository is offered nothing.
  - An account cannot approve its own pull request, or request changes on it.

  GitHub still decides; this only avoids offering what it would refuse.
- **Drafts.** They are kept for the session, per pull request. Closing the composer or opening another pull request loses nothing. A published draft is cleared.
- **AI writes nothing here by itself.** A finding from the AI review of the head (§18) arrives as the text of a comment on its line, to be edited and confirmed like any other.

**Tests (mocked provider):**
- Rust, `connections` (22):
  - each action's arguments come from typed fields only;
  - refusals run nothing: a bad account, repository, number or head, empty or oversized text, bad reviewer names;
  - the read again, then the action, run as the named account from `/`, with the token in those processes only;
  - nothing is published when the pull request moved, closed or could not be read again;
  - the outcome is unknown when the action's own process could not be followed;
  - the request deserializes as the renderer sends it.
- `githubPullRequests.test.ts`: the rules read and its parsing; the exact payload sent; each outcome.
- `PullRequestComposer.test.tsx` (8):
  - the three steps, and exactly what is published;
  - one's own pull request, and an environment token;
  - merge methods, permissions and blocked states;
  - the head of the changes read;
  - reviewer names;
  - an unknown outcome;
  - nothing is offered when the pull request is not open.
- `pullRequests.test.ts`: reviewer names and the text limits, which are the native command's.
- `invokeArguments.test.ts` (the payload is `request` only), `windowCommands.test.ts`, and the coverage table (160 commands).
- **Mutation checks: 18, all caught.** Rust: no head check; a merge without `--match-head-commit`; acting inside the repository; the text as a separate argument; a runner failure taken as a refusal. Renderer:
  - *Continue* publishing;
  - approving one's own pull request;
  - an environment token publishing;
  - logins compared case-sensitively;
  - read access merging, and a blocked pull request merging;
  - the draft dropped on a refusal;
  - the page's head used instead of the changes' head;
  - an exit other than 0, and a timeout, taken as published;
  - a server error taken as a refusal;
  - the rules read as the workspace's account;
  - reviewer names that take paths.

**Native verification** (lead, 2026-12-30, mocked provider). The setup:
- the Glyph Dev sandbox, with §13's fake gh;
- the fake extended for this section. It answers `pr comment|review|merge|edit` and `repo view` for `github.example.invalid/team/app`. Like GitHub, it refuses a merge whose head does not match `--match-head-commit` or whose state is not mergeable, and an account approving its own pull request. Its tokens name their account, so its log shows whom each call ran as;
- publishing as gh's active account, fixture-personal, which is not assigned;
- Carbon unless noted.

| Step | Result | Evidence |
|---|---|---|
| 1 Compose | #41 → *Review…*: "Publishes as fixture-personal, gh’s active account, not assigned." Opening ran `config get` for the account, and `repo view … --json viewerPermission,…` as fixture-personal. *Continue…* ran nothing | — |
| 2 Confirm | Shows the account and host, the repository, the number and title, the head `6c0039ed` "as the page was read", and the two lines exactly. It stayed open while the workspace was closed and reopened around three appearance changes, with no gh call | `98-pull-request-confirmation-four-appearances.png` |
| 3 Publish | `auth token --user fixture-personal`, then `pr view 41 --json headRefOid,state` and `pr comment 41 --body=<the two lines>`, both as fixture-personal from `/`, with `GH_ENTERPRISE_TOKEN` and `GH_HOST` set. Then the page, its checks and the list were read again. "Your comment on #41 was published as fixture-personal." | — |
| 4 Head moved | #41's head changed in the fake, behind Glyph's back. *Merge…* offered *Squash and merge* (the account's usual) and *Rebase and merge*, but not *Merge commit*, which the repository disallows. Publishing read the head again and stopped: "Pull request #41 changed since you read it: its head is now 0123456, not 6c0039e. Nothing was published…" No `pr merge` ran | `99-pull-request-head-changed-then-merged.png`, left |
| 5 Merge | After *Read again*: `pr merge 41 --squash --match-head-commit 0123456789…`, as fixture-personal from `/`. The page shows "Merged by fixture-personal" and offers no actions, and the list no longer has #41 | `99-…`, right |
| Cleanup | fixture-personal removed in Glyph (no gh call); the terminal back in relay; the app quit; `.zshrc` and `config.toml` restored, their hashes matching; the fake gh, its data and log, and the fixture repository deleted | — |

**Not built:**
- comments on a line and conversations (replies, resolving): built since, in §17;
- creating regular and draft pull requests: built since, in §15;
- checking out a pull request in an isolated worktree: built since, in §16;
- dismissing reviews;
- auto-merge.

**Not verified:**
- a real GitHub remote, since there is no authorized test account;
- the assigned-account path natively (covered by tests; the native command is the same);
- `viewerPermission` on GitHub Enterprise Server;
- merge queues: GitHub may queue a merge rather than merge it. So the note says GitHub *accepted* it, and the page, read again, shows the state.

## 15. Pull requests: creating regular and draft pull requests (stage 2, publishing)

Built by the lead on 2026-12-30 against a mocked provider and a fake gh, labelled as such, like §14. It changes GitHub, so §14's rules hold.

**What a person can do.** *New pull request* in the Pull requests workspace, or *Create in Glyph…* in Source Control's branch review when the branch has no pull request. Either opens the creator in the detail pane, for the branch checked out in that folder:
- *Into*: the base, filled with the default branch GitHub reports (`defaultBranchRef`), and editable.
- *From*: the branch and its last commit, read only.
- *Title*, filled with that commit's subject; *Description*, optional, in Markdown; *Create as a draft*.
- What was written is kept per repository and branch for the session.

**When Glyph offers nothing** it says why, in place of the form:
- no branch is checked out, or it has no commits;
- the branch is not on GitHub, tracks another remote's branch (a fork), or its upstream is gone;
- commits are not pushed yet, or GitHub has commits this folder has not pulled. Either way, the pull request would not hold what the person sees. The counts are as of the last fetch.

It also offers no *Continue…* for an archived repository, a base that is not a branch name Git allows or is the branch itself, a title that is empty, more than one line, contains control characters or exceeds 256 characters, or a description over GitHub's limit.

**How it creates** (`connection_gh_pr_create` in `connections.rs`; `PullRequestCreator.tsx`; the adapter's `create`):
- **Three steps.** The confirmation names the account and host, the repository, both branches, the head commit and its subject, draft or ready, and the exact title and description. *Continue…* creates nothing; only *Create pull request* does.
- **The folder is read again first.** If the branch moved, gained unpushed commits or stopped tracking GitHub since the confirmation, nothing is created, and the workspace reads the folder again so the form shows what is there now.
- **One native command, with typed fields.** It takes the account, repository, base, head, title, body and draft flag, and builds `gh pr create --repo HOST/OWNER/NAME --base=B --head=H --title=T --body=… [--draft]` itself. Each value is joined to its flag with `=`, so none can read as an option. It refuses branch names Git would not allow or that start with `-`, identical branches, and titles or bodies GitHub would not take. It runs as the named account with that account's token, from a neutral folder, so no repository configuration or hook runs.
- **A named account only**, chosen as §14's composer chooses it. A token from the environment that Glyph cannot name blocks it.
- **Outcomes.** Glyph reads the new number only from a line that is exactly this repository's pull request address. The list is read again and the new pull request opens. A timeout, a server error or a broken connection leaves the outcome *unknown*: Glyph says so, reads the list again, and asks the person to check before trying again. A refusal shows gh's words and "nothing was created". GitHub itself refuses a second open pull request for the same branches.
- Only the main window can reach the command: Settings cannot, and the payload is the typed request (`windowCommands`, `window_access`, `invokeArguments` tests).

**Limits** (for the audit):
- gh takes no head commit. GitHub creates the pull request from the branch as GitHub has it when the request arrives. Glyph checks the folder just before, and the new page shows the real head, but a push from another machine in between is not caught.
- Same-repository branches only. Forks still use GitHub's form (*Prepare pull request ↗* remains).
- No reviewers, labels, assignees, milestones or templates when creating. Reviews can be requested on the new page (§14).
- GitLab merge requests are not built. `create` is optional in the adapter, so the workspace offers nothing there.

**Tests:** connections (3: exact arguments and account; refusals; unknown when gh could not be followed); the adapter (3, including the number taken only from this repository's address); the creator (6); the workspace and the branch review (1 each); window access and payload pins. Mutations: 14 of 14 caught. They covered removing the re-read; proposing unpushed or unpulled commits or another remote's branch; *Continue…* creating at once; dropping the draft choice; allowing a base equal to the branch; offering an archived repository; reading unknown as refused; opening another repository's request; not opening the new pull request; and the adapter's unknown, identical-branch and number checks.

**Native verification** (lead, 2026-12-30, mocked provider; Carbon). The setup:
- the Glyph Dev sandbox, with §14's fake gh first on the login shell's PATH (checked with `command -v gh`);
- the fake extended to answer `pr create` as GitHub would: it creates from the remote-tracking branch and refuses a second open pull request for the same branches;
- a fixture repository `app` whose `feature/cache` matched its remote-tracking branch, made with the fixture's identity;
- fixture-personal (gh's active account, not assigned) restored in Glyph for the run.

| Step | Result | Evidence |
|---|---|---|
| 1 Compose | *New pull request*: "Into main" (from `repo view … defaultBranchRef`), "From feature/cache at 76df12c", the title "Cache the index", "Creates as fixture-personal, gh’s active account, not assigned." Opening ran `auth token --user fixture-personal` and `repo view` as fixture-personal. *Continue…* ran nothing | — |
| 2 Confirm | "Create this draft pull request on team/app?" with the account and host, both branches, the head and its subject, "As a draft…", the title and the two-line description exactly | `100-pull-request-create-confirmation.png` |
| 3 Branch moved | A commit added outside Glyph after confirming. *Create pull request*: "1 commit on feature/cache is not on origin yet. Push first… Nothing was created." No gh call. This build kept showing the old form; the fix since reads the folder again, and is covered by tests rather than a native rerun | `101-pull-request-create-refused-branch-moved.png` |
| 4 Create | After the commit was undone: `auth token`, then one `pr create --repo github.example.invalid/team/app --base=main --head=feature/cache --title=Cache the index --body=<the two lines> --draft`, as fixture-personal from `/`, with `GH_ENTERPRISE_TOKEN` and `GH_HOST` set. Then the list, and #49 opened: draft, feature/cache → main, head 76df12c9, the description as written. "Pull request #49 was created as fixture-personal." | `102-pull-request-created-draft-opened.png` |
| 5 Twice | Again for the same branch: "GitHub did not accept it, so nothing was created. The GitHub CLI said: “a pull request for branch "feature/cache" into branch "main" already exists:”" | — |
| Cleanup | fixture-personal removed from Glyph again (*Keep it in gh*; no gh call); the terminal back in relay; the app quit; `.zshrc` and `config.toml` restored, their hashes matching; the fake gh, its data and log, and the fixture repository deleted | — |

**Not verified:**
- a real GitHub remote, since there is no authorized test account;
- *Create in Glyph…* from the branch review natively (covered by tests; it opens the same creator);
- GitHub Enterprise Server's wording of the duplicate refusal.

## 16. Pull requests: checking one out in an isolated worktree (stage 2)

Built by the lead on 2026-12-30. The Git steps are tested against real Git; the provider is mocked, as in §14 and §15.

**What a person can do.** *Check out…* in an open pull request's header. One confirmation names the head the person read, where it comes from (the repository's remote and `refs/pull/N/head`) and the folder: `<repository>.worktrees/pull-N`, beside the repository, detached from any branch. *Check out* does it. Afterwards *Open in new terminal* is offered, and nothing more happens on its own. The worktree then shows in Source Control's Worktrees, which removes it.

**Why it is isolated, and how** (`pullRequestWorktree.ts`):
- **Git runs nothing from the pull request.** Every step runs with `core.hooksPath=/dev/null`, `core.fsmonitor=false` and `submodule.recurse=false`. Repositories using husky point `core.hooksPath` at a tracked folder, and a pull request can change what is in it. With real Git 2.50, a plain checkout ran the pull request's own `post-checkout` and `reference-transaction` scripts; with these options, none ran.
- **The head is the one the person read.** Git fetches `+refs/pull/N/head` into Glyph's own `refs/glyph/pull/N`, without tags, submodules or `FETCH_HEAD`. If the fetched commit is not the head the person read, nothing is checked out.
- **Untrusted before it has files.** The worktree is added with `--no-checkout`. Then `lsp_trust_exclude` takes the folder out of language-server trust, and only then are its files checked out. A trusted folder above it no longer lets a server start there; servers can run a project's build scripts. Only trusting that folder itself, through the native confirmation, overrides this. If the exclusion fails, Glyph removes the folder and checks out nothing.
- `lsp_trust_exclude` only takes trust away, and only the main window can reach it. The trust store keeps up to 1,024 such folders, and drops those that no longer exist when it adds one.
- Nothing is offered when the head was not read, when the remote's name cannot be passed to Git exactly, or when the pull request is already checked out.

**Limits** (for the audit):
- Opening a terminal there starts the person's shell as any folder does. Shell plugins that read project files, such as an auto-loading environment tool the person allowed, behave as they would in any clone.
- Filters the person configured (Git LFS, for example) run on checkout, as in any clone. They are the person's own tools, not the pull request's code.
- A language server already running for a trusted folder above is not restarted. From the exclusion on, Glyph sends it none of the folder's files.
- Fetching uses the repository's remote and the person's own Git transport identity, as *Fetch* does.
- `refs/glyph/pull/N` stays after the worktree is removed, keeping the fetched commit until it is deleted.

**Tests:** real Git (4: the checkout with no hook run and the exclusion before any file; a different head or a missing ref checks out nothing; a failed exclusion removes the folder; refusals); the panel (2); the view (1); the adapter's ref (1); Rust trust (the exclusion, component-wise, overridden only by trusting the folder itself); window reach (Settings cannot reach `lsp_trust_exclude`). Mutations: 11 of 11 caught.

**Native verification** (lead, 2026-12-30, mocked provider and real Git; Carbon). The setup:
- the Glyph Dev sandbox with §15's fake gh, and fixture-personal restored in Glyph for the run;
- a fixture repository `app` whose remote is `git@github.example.invalid:team/app.git`, fetched through an ssh stand-in in the fixture's own configuration. The stand-in serves a local bare repository, upload only;
- #49's head, `dbffbb28`, at `refs/pull/49/head`. It adds husky-style `post-checkout`, `reference-transaction` and `post-index-change` scripts, each of which leaves a mark in the sandbox home if it runs, and the clone has `core.hooksPath=.husky`.

| Step | Result | Evidence |
|---|---|---|
| 1 Confirm | #49 → *Check out…*: "Check out #49 in its own folder?", with the head `dbffbb28` "the head you read", "origin · refs/pull/49/head", and `app.worktrees/pull-49`. No gh call, and nothing fetched | `103-pull-request-checkout-confirmation.png` |
| 2 Check out | *Check out*: "#49 is checked out". On disk: `app.worktrees/pull-49`, detached at `dbffbb2`, clean, with the pull request's `.husky` scripts present and no mark from any of them. The sandbox's trust store lists the folder under `excluded`. No terminal opened | `104-pull-request-checked-out-nothing-ran.png` |
| 3 Head moved | The worktree removed, and `refs/pull/49/head` moved to a new commit behind Glyph's back. *Check out* from the page read before: "#49’s head is now 31073ce7, not dbffbb28, the one you read. Nothing was checked out." No folder was made | `105-pull-request-checkout-refused-head-moved.png` |
| Cleanup | fixture-personal removed from Glyph again; the terminal back in relay; the app quit; `.zshrc` and `config.toml` restored, their hashes matching; the fake gh, its data, the ssh stand-in, the fixture, its worktrees, the bare repository and the sandbox's trust file deleted | — |

**Not verified:**
- a real GitHub remote, since there is no authorized test account;
- natively, a language server refusing the folder under a trusted parent (Rust tests cover the rule; the trust store natively held the exclusion);
- Windows, where `core.hooksPath=/dev/null` names a folder that does not exist, which also means no hooks.

## 17. Pull requests: conversations on the code (stage 2, publishing)

Built by the lead on 2026-12-30. The provider is mocked, as in §14 to §16.

**What a person can do.**
- *Discussion* lists the conversations on lines of the code: open ones first, then by file and line. Each shows its place, its comments, who resolved it and whether its line has changed since (outdated). A resolved one starts folded, as on GitHub.
- *Files* places each conversation under its line, on its side (an old line, or a new or unchanged one).
- In both places, an open pull request offers *Reply…* and *Resolve…* (or *Unresolve…*).
- Every line of the changes has a comment button. It shows on hover and on keyboard focus. The diff has one tab stop, and the arrow keys, Home and End move between lines, so a long diff is not hundreds of tab stops.
- A reply and a comment on a line go through the composer's three steps (§14). The confirmation names the account, the pull request, the head, the conversation or the line as read, and the exact text.
- Resolving has nothing to write, so it opens at its confirmation: two presses in all.
- Each reply and line comment keeps its own draft for the session.

**Why it is safe, and how:**
- **Reading takes a native command of its own.** `gh api` is not in the read-only list (§12), because it can change anything. `connection_gh_pr_threads` takes typed fields (account, host, repository, number) and runs one fixed GraphQL query, a read, from outside any repository. Only the main window can reach it.
- **Answering is an action like the others.** Reply, resolve and unresolve are `addPullRequestReviewThreadReply`, `resolveReviewThread` and `unresolveReviewThread`. Each has a fixed mutation and goes to `connection_gh_pr_act` as typed fields.
- **No text can become an option or a file.** Every value goes to gh as one `--raw-field=` argument, which gh sends as a string, never reading a file for `@`. The line number is the only typed field, and Glyph writes it.
- **The pull request is read again first** (§14): a new head, or a pull request no longer open, stops any action.
- **A reply or a resolution also reads the conversation again.** It must still be a review thread of this pull request in this repository, with the resolved state and comment count the person read. So a comment added since cannot be answered, or hidden by resolving, unread.
- **A comment on a line names the head the person reviewed.** It uses REST `pulls/N/comments` with `commit_id`, so GitHub places it on that commit's line or refuses it. It is offered only on changes read at a known head.
- **Lines are matched only at one head.** Conversations go under their lines only when they and the changes were read at the same head. Otherwise Files says so and leaves them in Discussion.
- **Names are checked as typed.** The path must be relative, with no empty, `.` or `..` part and no control character. The conversation id must be a GitHub node id. GitHub checks the rest.

**Limits** (for the audit):
- A comment covers one line; a range of lines is not built.
- Each comment is published on its own, as GitHub's *Add single comment*. Gathering them into one review is not built.
- Glyph reads up to 100 conversations with up to 100 comments each, and says when there are more.
- Conversations on a whole file, rather than a line, show in Discussion only.
- Resolving needs GitHub's permission (write access, or being the pull request's author). Glyph does not check it first, and GitHub's refusal is shown.
- The account that reads the conversations is the workspace's; the account that publishes is the confirmed one (§14).

**Tests:**
- Rust, `connections`: every new action shape that cannot be named exactly is refused and runs nothing. Five new tests cover:
  - the read, which runs one fixed query from outside the repository;
  - read requests it cannot name, which run nothing;
  - replying, resolving and unresolving only a conversation on this pull request, as it was read;
  - publishing nothing when the conversation changed or is elsewhere;
  - a comment on a line, at the reviewed head.
- Window access, in Rust and in the frontend's list: Settings cannot reach `connection_gh_pr_threads`.
- The adapter (3), the model (1, places including the old side), the diff view (1) and the composer (4).
  - The diff view's test covers the buttons, their labels, one tab stop with the arrow keys, notes on their side, and both layouts.
  - The composer's tests cover:
    - a reply, counting GitHub's total rather than the comments shown;
    - resolving and unresolving, with separate drafts, and a refusal kept at the confirmation;
    - a comment on a line, and none when the heads differ;
    - nothing offered on a merged pull request.
- The panel: one conversation read on *Files*.
- Mutations: 23 of 23 caught, 12 in Rust and 11 in the frontend.
  - Rust: no second read of the conversation; another pull request's or another repository's conversation; a resolution or a new comment since reading; a line comment not bound to the head; the text as a typed field; a path climbing out; any node id; resolving a resolved conversation; reading as an account on another host; reading inside the repository.
  - Frontend: lines placed at another head; line comments on a closed pull request; resolving without the confirmation; the count read instead of GitHub's; one draft for every reply; any conversation id; another pull request's conversations; comment links not checked; every comment button a tab stop; notes under the other side; the kind of resolution ignoring the state.

**Real gh, offline** (2026-12-30). The installed gh 2.92.0 ran with a scratch home and configuration against `github.example.invalid`, which does not resolve, with its request logging on:
- `--raw-field=body=@<file>` went as that literal text, and the file was not read;
- `--raw-field=extra=--method=DELETE` stayed a string variable;
- `--field=line=10` and `--field=number=42` went as integers.

Nothing left the machine but the failed name lookup.

**Native verification** (lead, 2026-12-30, mocked provider; Carbon). The setup:
- the Glyph Dev sandbox with §15's fake gh, extended for conversations, and fixture-personal restored in Glyph for the run;
- #42 with three conversations: an open one on line 6, a resolved one on old line 8, and an outdated one in `src/rateLimit.ts`.

| Step | Result | Evidence |
|---|---|---|
| 1 Files | #42 → *Files*: the open conversation under line 6, with *Reply…* and *Resolve…*; the resolved one folded under old line 8; the outdated one in Discussion only. *Discussion* counted the conversations once they were read. Each read ran as gh's active account, from `/` | `106-pull-request-conversations-on-lines.png` |
| 2 Comment on a line | *Comment on line 10* → text → *Continue…*: "Publish this comment on src/queue.ts, line 10?", with the account, #42, the head `2103795b` "the changes you read", the line's code and the exact text | `107-pull-request-line-comment-confirmation.png` |
| 3 Publish | *Publish comment*: "Your comment on src/queue.ts, line 10 was published as fixture-personal." The fake gh's log has `pr view 42 --json headRefOid,state`, then `api repos/team/app/pulls/42/comments --hostname=github.example.invalid --method=POST` with `commit_id=2103795b…`, `path=src/queue.ts`, `line=10` and `side=RIGHT`. Both ran as fixture-personal from `/`, with the token set for those calls only. The new conversation showed under line 10 when the page was read again | — |
| 4 Resolve after a new comment | A third comment was added to line 6's conversation behind Glyph's back. *Discussion* → *Resolve…* → *Resolve conversation*: "That conversation has 3 comments now, not the 2 you read. Nothing was published. Read it again first." The log has the token read, `pr view` and the conversation check, and no `resolveReviewThread` | `108-pull-request-resolve-refused-after-new-comment.png` |
| Found and fixed | Three defects were fixed, and each was checked again natively after a rebuild:<br>• The file list's rules for its own rows (`.pr-file-list summary`, `.pr-file-list details`) also matched a conversation inside a file's diff. Its summary took the monospace face, padding and a rule, and its card took the file's surface. The rules now apply to the list's own rows only.<br>• The expanded diff opens in a portal outside the workspace. There a conversation had neither the workspace's tokens nor its resets; it now carries both.<br>• *Discussion* said "line 8" for a conversation on the old side. It now says "old line 8", as the composer does | — |
| Cleanup | fixture-personal removed from Glyph again (*Keep it in gh*); the app quit; `.zshrc` and `config.toml` restored, their hashes matching; the fake gh, its data and the fixture removed, leaving only `projects/relay` | — |

**Not verified:**
- a real GitHub remote, since there is no authorized test account. In particular: GitHub refusing a line outside the changes, or a resolution without permission; conversations on a range of lines, written on GitHub;
- natively, Graphite, AMOLED Black and Light. The conversations use only the workspace's tokens, which §13 verified in all four;
- Windows and Linux.

## 18. AI review of a pull request's head commit (10C)

Built by the lead on 2026-12-31. Tests only: real Git for the review, a mocked provider for the pull request.

**What a person can do.** *Review with AI…* in an open pull request's header, shown while AI is on and the head was read. It fetches that head and opens Source Control's AI review on it: "Pull request #N · head <8> against <base>". Nothing goes to a model until *Review with AI* there, as for every review (§7).

Each finding of that review then has *Draft a comment on #N…*. It opens the pull request on *Files* with a comment on the finding's line already written: its title, explanation and suggested correction. The person edits it, and *Continue…* and *Publish comment* publish it as any line comment (§17), after a confirmation naming the account, the head and the exact text.

**How it stays bound to what was read** (`pullRequestWorktree.ts`, `aiReview.ts`):
- **The head read, fetched as for a checkout.** That is the head the changes were read at, or else the page's. Git fetches `+refs/pull/N/head` into `refs/glyph/pull/N` with §16's options: no hooks, fsmonitor, submodules, tags or `FETCH_HEAD`. If the fetched commit is another, nothing opens: "#N’s head is now <new>, not <read>, the one you read. Nothing was sent. Read it again, then review the new changes."
- **Exactly that commit.** Only a full object id is accepted. The review reads `<head>^{commit}` and requires the same id back, so a branch name, an abbreviation or an annotated tag's id is refused. It diffs from where the head diverged from `refs/remotes/<remote>/<base>`, as last fetched, with the review's usual options (no external diff, no textconv). What is checked out does not matter.
- **Findings at that head.** Line numbers are the head's, and the review says so: the files in the folder may differ. A later push does not change a review already made, which names its head.
- **No gh call and nothing run.** The fetch is the only remote step, made with the person's own Git transport identity, as *Fetch* is.
- **A finding is drafted only where it was found.** The workspace drafts it once it has read the changes, only if they were read at the head the review was of and show the finding's line on the new side. Otherwise it drafts nothing and says why: "The AI review was of #N at <a>, and its changes here were read at <b>. Review the new head with AI." or "<path>, line L is not in #N’s changes as GitHub shows them, and GitHub takes comments only there." The request opens the pull request only in the repository it was reviewed in, and a draft without that repository is dropped. A note the person already wrote for that line is kept, and the finding is not added. A finding from a review of anything else, even in the same panel, has no such action. Publishing reads the pull request again and refuses another head (§14).

**Limits** (for the audit):
- `refs/glyph/pull/N` stays, as after a checkout (§16).
- Glyph does not fetch the base; it uses the remote-tracking branch as last fetched.
- Source Control reviews in the workspace's repository, where the pull request's head was fetched.

**Tests:** real Git (the head read is reviewed whatever is checked out; a missing head, a branch name, an annotated tag's id and an unnamed base are refused; a malformed head is never fetched); the AI review panel (1); the pull request view (2: the fetch's exact arguments and the request made; a head that moved, also after its changes were read; a failed fetch; nothing offered while AI is off). Drafting: the composer (3: drafted, edited and published at the head reviewed, once; refused at another head, on a line the changes do not show and on a pull request that is not open; the person's own note kept); the workspace (1: only with the repository it was reviewed in, and only once); the AI review panel (the action, its text, and none for another scope); Source Control's wiring (1). Mutations: 22 of 23 caught, one after the malformed-head test was added. The one left, the panel's key for a pull request falling back to its scope, is equivalent: each request remounts the panel.

**Not built:** a comment on a range of lines, which §17 does not offer either: a finding spanning lines is drafted on its first.

**Not verified:** natively, and against a real GitHub remote.
