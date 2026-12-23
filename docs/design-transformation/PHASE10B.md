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
| Conflict resolution | `ConflictReview` shows ours, theirs and base, and *Mark resolved* stages the saved file after an explicit confirmation. The matrix's "read-only" is out of date. Taking one side, aborting a merge and starting a merge or rebase are missing | Partial |
| Worktree management | Only detection: a branch checked out in another worktree cannot be switched to. No list, create or remove | Missing |
| Safe checkpoints and selective recovery | None. Undo exists only for AI edits (PHASE10A §18) | Missing |
| Structured AI code review with findings | None: no severity, path, lines or evidence model, and no jump to location | Missing |
| Multiple repositories per workspace | Several project roots (`projectRoots.ts`); Source Control follows the active one | Partial |
| Multi-account GitHub identities | Connections reads the commit identity and transport per folder (`connection_git_identity`), read-only | Partial |

## 2. Git never inherits another repository

Glyph's own Git ran with the whole environment of whatever launched Glyph. `GIT_DIR`, `GIT_WORK_TREE` and `GIT_INDEX_FILE` are set inside Git hooks, `git rebase -x` and `git bisect run`, and some shells export `GIT_DIR` for a dotfiles repository. Launched from such a place, every Git command in Source Control would have read and changed another repository than the folder on screen. The matrix listed this as "not verified".

`shell_run_command` now removes, for Git and the GitHub CLI only, the variables Git treats as belonging to one repository (`git rev-parse --local-env-vars`), plus `GIT_NAMESPACE` and injected configuration (`GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_*`, `GIT_CONFIG_VALUE_*`). Authentication settings such as `GIT_SSH_COMMAND` and `GIT_ASKPASS` are the person's own and are kept. `git_patch.rs` and Connections already removed every `GIT_*` variable.

**Tests** (`shell.rs`):
- Git and gh lose each listed variable and keep the authentication ones; other programs are untouched.
- In a real repository, with `GIT_DIR` and `GIT_WORK_TREE` pointing at a second repository, Git reports the folder it runs in.
