# Return review · Glyph design transformation

**Floating Islands is ready for its first owner review.** The preview includes native before-and-after pairs, compact layouts and measured terminal dimensions. [Review the workspace](../../design/review/floating-islands-preview/README.md)

Maintained during the autonomous run (extended authorization, 2026-12-24) and updated at each checkpoint. Last updated 2026-12-31, after agent orchestration's core. The [live handoff](HANDOFF.md) is the source of truth for state and next steps; the [acceptance checklist](ACCEPTANCE.md) is the hands-on companion to this page.

Each status below comes from the phase document named in the row; nothing here is newer than those documents. Labels:

| Label | Meaning |
|---|---|
| **Native** | Verified in the running app (sandbox build), with evidence |
| **Partial** | Some of it verified natively; the rest by tests, as the row says |
| **Tests** | Covered by automated tests only |
| **Unverified** | Neither, or only by reading the code |
| **Blocked** | Needs credentials, hardware, accounts or a platform not available here |
| **Not started** | No implementation yet |

Evidence paths are relative to `design/review/`.

## 1. Where things stand

| Phase | Status | Document | Commits |
|---|---|---|---|
| 00–05 | Baseline, studies and CORE reference; Phase 05 is the approved design reference | [BASELINE](BASELINE.md), [CORE](CORE.md), [PHASE05](PHASE05.md) | `0cefe20` → `ff6267d` (14) |
| 06 | Approved 2026-12-22: production integration, review checkpoint | [PHASE06](PHASE06.md) | `af29835` → `2069533` (4) |
| 06B | Accepted 2026-12-22 | [PHASE06B](PHASE06B.md) | `6f1048e` → `3987cb9` (4) |
| 07 | Accepted | [PHASE07](PHASE07.md) | `25d86da` → `b87dc39` (11) |
| 08A | Accepted | [PHASE08A](PHASE08A.md) | `e97b9cb` → `b305846` (7) |
| 08B | Complete | [PHASE08B](PHASE08B.md) | `a0a1c21` → `53db057` (52) |
| 08C | Complete; operator refinements landed during 10A | [PHASE08C](PHASE08C.md) | `77df4f5` → `18a7d62` (26), then `4389009`, `d318429`, `5b59dbb` |
| 09 | Complete | [PHASE09](PHASE09.md) | `e7339d0` → `ff34713` (19) |
| 10A | Complete (§1–20); operator review still open | [PHASE10A](PHASE10A.md) | `df3fc59` → `79d3779` (25, plus `5b59dbb`) |
| 10B | §1–§13 done. §12, GitHub multi-account support (the Git Identity Manager, approved 2026-12-24), is integrated and verified natively in four appearances (2026-12-25). §13, the native pull request experience's first stage (a read-only review workspace), is verified natively in four appearances against a mocked provider (2026-12-30). Its second stage is built against a mocked provider, because no test account exists: the review actions (§14), creating regular and draft pull requests (§15), checking one out in an isolated worktree (§16) and conversations on the code (§17), each verified natively (2026-12-30) | [PHASE10B](PHASE10B.md) | `435d5cf`, `0477ed4`, `a954dd4`, `dce1c7b`, `451928f`, `0024ccd`, `df3ab14`, `b2d6145`, `1182018`, §11's commit, then WS-A's 7 commits to `09a65f6`, `73bd9ba`, `0dbe5f8`, the §12 checkpoint, `5169d79` and the §13 verification (see `git log`) |
| Tab management | Accepted as an intermediate checkpoint (2026-12-24). Done: the unsaved-text fix, relaxed sizing, continuity, order, indicators, overflow, the Tab Navigator, and Close Others and Close to the Right. Grouping is deferred | [TAB_MANAGEMENT](TAB_MANAGEMENT.md) | `539e673`, `a970b92`, `3e4cff3` |
| Production Guard | Mandatory (recorded 2026-12-24). The read-only audit of every AI execution path and its six interim fixes are done (2026-12-24). Enforcement is 10C work, and Phase 12 makes it a security gate | [PRODUCTION_GUARD](PRODUCTION_GUARD.md) §7 | `5a58159`, then the interim fixes (see `git log`) |
| 10C, 10D | 10C is in progress: the Production Guard enforcement core is integrated (`804c52d`, 2026-12-30; PHASE10C). An independent review found 5 high, 5 medium and 5 low findings. A second review of WS-B's fixes (`bdf7e36`) found two critical bypass families and seven high findings. All are fixed except M3 (write-then-run), a documented limit (PHASE10C §15–§16). PHASE10C §13's native steps 1–16 pass on the sandbox build (2026-12-30), three after fixes found there; VoiceOver, the `ssh` stand-in and a few others remain tests only (§13). Task provenance and the repository check are built (2026-12-31, §17): every approval is bound to the folder's repository, worktree and HEAD, and a task's or Pilot's command in another one waits for approval; tested with real Git and verified natively (a branch switch asks, a second switch refuses the stale approval). MCP servers start on demand, and each approval is bound to the server's configuration and the tool's declaration (§18, tests only). A signed-in CLI gets only what it needs to start and its own sign-in, and none starts where the workspace or terminal is Production protected (§19, tests only). An AI review of a pull request reviews the head the person read, fetched and checked, and a finding can be drafted as a comment on its line, published only after the usual confirmation (PHASE10B §18, tests only). Agent orchestration's core: Settings → Models says what each engine can do in Glyph, and the Tab Navigator shows each terminal's task with its engine (§20, tests only); the rest is proposed as deferrals. The review uses the terminal's cloud and Terraform selections for commands without a flag (PHASE10D §2, tests only). 10D: local cloud, Terraform and Python context is integrated and shown in the Context Bar, verified natively in four appearances (PHASE10D §1); the integrated developer browser (operator brief, 2026-12-25; WS-C) is integrated (`6d5ce9a`, 2026-12-30) after the lead's review and a security review whose findings are fixed: channel messages only to their own webview, previews' data in memory, local pages through a checked scheme kept off the network (PHASE10D_BROWSER). Its native checks are done (§10, 2026-12-31): seven problems found there are fixed, three in `4b23324`, a crash on restoring a failed page in `12f1b43`, and a page a pixel short, custom sizes ignoring Enter and a cropped frame's wording after that; outside the browser, another terminal's running command no longer makes the active one busy. Both carry the mandatory Production Guard (recorded 2026-12-24): enforcement in 10C, verified target information in 10D | [PHASE10D](PHASE10D.md), [PHASE10D_BROWSER](PHASE10D_BROWSER.md), [ENGINEERING_ROADMAP](ENGINEERING_ROADMAP.md) §Production Guard | `b915b08`, `fbf017f`, `6d5ce9a`, `4b23324`, `12f1b43` |
| Parallel development | Operator brief, 2026-12-24. Wave 1: the Git Identity Manager is integrated and verified natively; the Production Guard core is integrated after two independent reviews (2026-12-30); the developer browser (WS-C) is integrated and verified natively, and its worktree removed. Wave 2: the lead built and verified the pull request workspace, both stages. The lead merges, verifies and pushes each one | [HANDOFF](HANDOFF.md) **Parallel development** | `5620eb9` (base) |
| 11 | Hardening done: per-window command access and a strict content security policy, verified natively. The terminal bridge's `husk cp`, which let output run commands, is removed, and the command arguments Tauri ignored are fixed (§7–§8). The command failure notification is refined in the CORE material and verified natively (§9). The acceptance projects (real-world validation) have not started | [PHASE11](PHASE11.md), [ENGINEERING_ROADMAP](ENGINEERING_ROADMAP.md) §Acceptance | `31e68a0`, `de80a3d`, `844ec56`, `072c8c6`, `2ec97d3` |
| 12 | Gate: evidence is prepared, the audit is never marked complete here. Production Guard is a mandatory security gate, and release waits on it | [ENGINEERING_ROADMAP](ENGINEERING_ROADMAP.md) §Astra audit scope | — |
| 13 | Release preparation was authorized on 2027-01-01 (version 1.0.0, Glyph's name and icons, the release notes, CI validation on three platforms), then suspended by the operator the same day before any release operation ran. Nothing was merged, renamed, tagged, built for release or published | [GLYPH_REPOSITORY_MIGRATION](GLYPH_REPOSITORY_MIGRATION.md), [HANDOFF](HANDOFF.md) §12 | `8c14d1a` → `89daffa`, then the corrections `299166c`, `861f7d4`, `a057603` |
| Visual refinement | Operator briefs of 2027-01-01 and 2027-01-02, on hold from release work: the semantic colour and icon system, the floating rail, the unified sidebar rows and panel headers, the shell gaps, the contextual panel with the Working Set, the Settings and infrastructure views on one scale, the motion pass, context-menu Command Center entries, folder silver, the selected tab, capsule headers and seam grips. Verified natively in four appearances (`visual-refinement-2027-01-02/`) | [HANDOFF](HANDOFF.md) §3, §9 | `014809e` → `787fac0` (see `git log`) |

The history is linear: 422 commits on `design/transformation` since `821c07c`, the `main` commit it started from, all pushed. Workstream and specialist branches join it by fast-forward only. Nothing was merged into `main`, tagged, released or force-pushed. The version reads 1.0.0 from the prepared release, which the operator put on hold before any release operation ran.

**Last full regression** (2027-01-02, at `787fac0`, the visual refinement's last implementation commit): tsc clean; Vitest 484 files (483 passed, 1 skipped), 7,851 passed and 10 skipped (8 of them the real-server language-server run, which needs `GLYPH_LSP_SERVERS`), with two workers; Rust 367. The run before it, at `04dcbe5`, had one failure in `windowCommands.test.ts`, fixed in `787fac0` ([HANDOFF](HANDOFF.md) §3.2).

## 2. Launch the builds

All commands run from the worktree (`$HOME/husk/design-lab.local`); open that folder, not its parent. Details: [DEV_PROFILE](DEV_PROFILE.md).

**Sandbox build** (synthetic profile; the safe one to try things in):
1. `scripts/glyph-dev.sh build` builds the debug app into `.glyph-dev/Glyph Dev.app`. `launch` never rebuilds, so build again after pulling.
2. `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch`. Add `GLYPH_DEV_SANDBOX_KEYSTORE=1` to give the clipboard vault its stand-in key, since the synthetic home has no keychain.
3. Profile `/private/tmp/glyph-dev-sandbox`, created on first use. The workspace is the `projects/relay` fixture, the Git identity is `Fixture <fixture@example.invalid>`, the environment is cleared down to an allowlist, and the clipboard is profile-local. Resetting it: DEV_PROFILE §Sandbox reset.
4. For AI features without a real provider, start the fixture: `GLYPH_FIXTURE_CHUNK_MS=40 node design/phase07/tools/fixture-ai.mjs 1234`, then point Settings › AI › Local / OpenAI-compatible at `http://127.0.0.1:1234/v1`. With `GLYPH_FIXTURE_DUMP=<file>` it records every request it receives. It never contacts a model and answers on 127.0.0.1 only.

**Personal dev build** (your real files; use with care):
1. `scripts/glyph-dev.sh run` builds and launches; `status` and `attach` are also available.
2. HOME becomes `~/.glyph-dev/home`, which mirrors your real home through links, so **the shell is real and acts on real files**. `~/.husk/config.toml` is copied once (opt out with `GLYPH_DEV_SEED_CONFIG=0`); API keys are not copied. AI CLI credentials are linked only after `GLYPH_DEV_AI_CLI=1 scripts/glyph-dev.sh prepare-profile`.
3. The keychain prefix is `glyph-dev.`; the updater and crash reporting are off.

Neither build touches the installed app (`/Applications/husk.app`) or its stores (`~/.husk`, `com.akikp.husk`, unprefixed keychain services).

**Regression commands:** [WORKFLOW](WORKFLOW.md) §From worktree root.

## 3. Features by area

### Terminal and personalization

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Terminal DNA: font stack, 1.6 line height, cursor, insets, ANSI; chrome never touches xterm | Native | `phase06/before/terminal.png` against `phase06/after/terminal-carbon.png` | PHASE06 §4–5; FIDELITY |
| Per-appearance ANSI palettes; a cursor kept readable in every appearance | Native | `phase10a/22-theme-surfaces-*.png` | PHASE10A §12 |
| Welcome banner scope; letter spacing | Partial (controls and letter spacing natively; padding and cursor colour by tests) | `phase08a/settings/02-terminal.png`, `phase08a/studio/06–08` | PHASE08A |
| Appearance Studio: whole-window preview, xterm stage, Apply, Cancel, Reset | Native | `phase08a/studio/01–09`; `phase08a/recordings/` | PHASE08A |
| Command outline; save observed commands as a workflow | Native | `phase08b/outline/`, `phase08b/workflow/` | PHASE08B |
| Failed command blocks; command failure notification, refined in the CORE material (one line or two, split panes, narrow windows, a remote session, four appearances) | Native, except pointer presses keeping the keyboard in the terminal (tests) | `phase10a/05-failed-command-block.png`; `phase08c/20–23`; `phase11/06–19` | PHASE10A §5; PHASE08C; PHASE11 §9 |
| Command picker Copy and Ask, attached to a detached chat too | Partial (Copy not run: it would replace your clipboard) | `phase10a/41–43` | PHASE10A §20 |
| Shell integration: no global gitconfig writes, integration-file race fixed | Native | `phase09/09–10` | PHASE09 §4 |
| bash previous-command fix; fish, PowerShell, bracketed paste | Partial (bash 5.2 in a container; fish and pwsh not installed; native paste not run) | — | PHASE09 §4, §9 |
| Guided terminal setup, prompt styles, terminal search | Not started | — | TERMINAL_PERSONALIZATION; EVERYDAY_EXPERIENCE |

### Tabs, panes and quitting

| Feature | Status | Evidence | Source |
|---|---|---|---|
| CORE tab row, pane actions, Focus mode, responsive sidebar | Native | `phase06b/refined/`, `phase06b/recordings/06b-keyboard-interactions.mp4` | PHASE06B |
| ⌘1–9 from the editor; ⌘T, ⌘D; session restore | Native | `phase06b/refined/editor-cmd1.png`; `phase06/after/` | PHASE06; PHASE06B |
| Reopen Closed Terminal (live reattach, split restored in place, listed in Background jobs) | Partial (reconstruction after expiry by tests) | `phase10a/06–08`, `24–26` | PHASE10A §6, §13 |
| Quit protection (⌘Q, window close, Dock, logout, Apple Event) | Partial (a real Dock click and a real logout not exercised) | `phase10a/09`, `32` | PHASE10A §8 |
| Unsaved editor text on tab close and on quit | Native | `tabs/01–03` | TAB_MANAGEMENT §2 |
| Windows and Linux end of session | Blocked (Tauri exposes neither) | — | PHASE10A §8 |
| Relaxed adaptive sizing: shared 184 px width compressing to 128 px, compact pinned tabs, stable Split and Focus, named close buttons | Native, except the pointer-only width hold and hover tooltip (tests) | `tabs/04–10` | TAB_MANAGEMENT §3 |
| Continuity: tab ids and docked chats, titles and names across restarts and reopening, editor tabs after visiting a folder | Native (restart, rename and reopen); the rest by tests | — | TAB_MANAGEMENT §4 |
| One visual order (⌘1–9, Ctrl+Tab from fields), running and unsaved indicators, overflow fades and count | Native, in four appearances and compact density, at 3 to 50 tabs and at 1000 and 760 px | `tabs/11–12`, `20–23` | TAB_MANAGEMENT §5 |
| Tab Navigator (⌘⇧A, the overflow control, `tabs:`): recent first, observed state only, default results unchanged | Native | `tabs/13–14` | TAB_MANAGEMENT §6 |
| Close Others and Close to the Right: kind and strip order, pinned tabs kept, the running-work question under retention, one unsaved-text question, one notice with Reopen, keyboard menu and focus return | Native, except agents and remote sessions (tests) | `tabs/15–19` | TAB_MANAGEMENT §7 |
| True terminal Focus Mode: chrome hidden by presentation only, splits kept, ⌘⇧Enter with Escape never taken, one PTY resize per pane per transition, AI replies and drafts carried through | Native, except the Windows and Linux window controls, the review cue and window dragging (tests) | `focus/02–05` | FOCUS_MODE §2, §4 |
| Focus Mode's look, the Focus Capsule: chosen from native studies of three directions and three materials in four appearances. Always visible, centred on the window and on the header's centre line, opaque and lifted; it opens the Tab Navigator anchored under it with no terminal resize; long titles, many tabs and narrow windows hold | Native, except hover, the focus ring, compact density and the Windows and Linux controls (tests) | `focus/06–33`, `focus/capsule-navigator.mp4` | FOCUS_MODE §6 |
| With motion off, closing the Command Center or the Tab Navigator returns the keyboard (a defect in the behaviour checkpoint's fix) | Native | — | FOCUS_MODE §6 |
| Unfocused split panes fit their own size (an older defect found during Focus Mode) | Native | `focus/01` | FOCUS_MODE §5 |
| A new shell starts at its pane's measured size, so no `%` mark sits above a restored pane's first prompt | Native | `focus/34` | FOCUS_MODE §5 |
| The Command Center returns the keyboard to where it was opened from after a command that leaves it nowhere (an older defect) | Native | — | FOCUS_MODE §5 |
| A pane takes the active role whenever its terminal gets the keyboard, by Tab or assistive technology as well as a click, so Ask Glyph reads the pane the user is in | Native | `production-guard/01` | PRODUCTION_GUARD §7 |

### Workspace sidebar and Working Set

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Workspace tile, Explorer rows, Working Set (pinned, open, recent, changed) | Partial (pinning from the Explorer menu not run) | `phase06b/refined/workspace.png`; `phase08b/working-set/01-explorer.png` | PHASE06B; PHASE08B |
| Sidebar refinement in four appearances | Partial (hover-revealed Pin by tests) | `phase10a/20-*`, `21` | PHASE10A §11 |
| Settings takes the sidebar's room | Partial (reveal motion not recorded) | `phase10a/30–31` | PHASE10A §16 |
| Several project roots; native file watcher | Partial; watcher missing | — | PHASE10B §1; CAPABILITY_MATRIX |

### Command Center and Glyph Recall

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Palette geometry; highlight follows the top result | Native | `phase06b/compare/palette-*`; `phase08c/10-*` | PHASE06B; PHASE08C |
| One suggestion engine, Command Composer | Native | `phase10a/01–03` | PHASE10A §1 |
| Glyph Recall (most run here, outcome filters) | Native (saved commands and per-command folder not done) | `phase10a/04-recall-outcomes.png` | PHASE10A §3 |
| Go to symbol (`code:`, `sym:`) | Native | `phase10a/29-go-to-symbol.png` | PHASE10A §15 |
| Tab search in ⌘K (`tabs:`, the Tab Navigator) | Native | `tabs/13–14` | TAB_MANAGEMENT §6 |
| Ctrl+R choice, generated shortcut list | Not started | — | COMMAND_CENTER |

### Ask Glyph

| Feature | Status | Evidence | Source |
|---|---|---|---|
| CORE composer, activity row, Escape stops a request | Native | `phase07/ask/`, `phase07/recordings/` | PHASE07 |
| Docked, detached and full-workspace parity; full-workspace reading layout | Native | `phase08b/completion/14–15`; `phase10a/10–11` | PHASE08B; PHASE10A §9 |
| Response provenance and Details, in four appearances | Native | `phase10a/12-ask-glyph-details-*.png` | PHASE10A §9, §13 |
| Conversation library: two-line titles, Pinned, Group by workspace | Partial (hover row actions by tests) | `phase10a/13`; `phase10a/recordings/ask-glyph-*.mp4` | PHASE10A §9 |
| Dock width Auto and Manual; dock side keeps the draft | Partial (dragging to Manual not run) | `phase08b/width/`, `phase08b/dock/` | PHASE08B |
| Conversation scopes, pane chats, context review, Project Lens, Ask about this pane | Native | `phase08b/completion/`, `phase08b/ask-pane/` | PHASE08B |
| Per-conversation provider and model | Partial (switch review by tests) | `phase08b/completion/07` | PHASE08B |
| Approvals waiting in other conversations | Tests (the fixture makes no tool calls) | — | PHASE08B |
| Adaptive reply budgets; Reply length preference | Partial (preference natively) | `phase10a/27` | PHASE10A §13–14 |
| Explain holds output that may hold a secret until "Analyze anyway", for that output only; Suggest leaves such a tail out of its request and says so | Native (fixture request log) | `production-guard/02–03` | PRODUCTION_GUARD §7 |
| An automatic follow-up uses the conversation's pinned provider and model, and reports one that is gone | Tests (the sandbox has one provider) | — | PRODUCTION_GUARD §7 |
| Terminal Pilot: every step over SSH waits for approval, and each card names where it runs, the folder and the model its output goes to | Tests and mutations (natively, remote Diagnose cannot start in an SSH session: see Known defects) | `production-guard/04` | PRODUCTION_GUARD §7 |
| Any real provider | Unverified (open gate: live AI provider) | — | HANDOFF |

### Task Mode and AI edits

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Task card; plan "N of M done" through a restart; checklist marks | Native (fixture) | `phase08b/completion/13`; `phase10a/40`, `44`, `45` | PHASE08B; PHASE10A §19 |
| Task card and strip in each appearance | Unverified (needs a live supervised task) | — | PHASE10A §14 |
| *Apply all* as one change with one Undo; automatic checkpoint before an AI edit set | Tests (the fixture proposes no edits) | — | PHASE10A §18; PHASE10B §3 |
| Auto-apply sends hooks, credentials, CI, infrastructure, build configuration and manifests to review, naming the file and why | Tests and mutations (needs a model that proposes edits) | — | PRODUCTION_GUARD §7 |
| Unified persistent approvals, per-task provenance | Per-task provenance and the repository check built and verified natively (2026-12-31); approval binding and invalidation as PHASE10C §5 describes | — | PHASE10C §5, §17 |

### Editor and language intelligence

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Monaco per appearance | Native | `phase10a/22-*` | PHASE10A §12 |
| Language servers in trusted folders (24 adapters, 26 languages) | Partial: in the app with clangd; TypeScript (two servers), Pyright, gopls, rust-analyzer and clangd through the real-server run; Kotlin experimental; 18 adapters unverified and labelled so | `phase10a/33–39` | PHASE10A §17 |
| Settings › Language servers in four appearances | Native | `phase10a/36` | PHASE10A §17 |
| Remote language servers; large-file guard | Not started | — | PHASE10A §17; CAPABILITY_MATRIX |

### Git and Source Control

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Glyph's Git never inherits another repository's environment | Tests (including a real repository) | — | PHASE10B §2 |
| Checkpoints and selective restore | Partial (typing a checkpoint name; the automatic checkpoint before AI edits) | `phase10b/01–03` | PHASE10B §3 |
| Worktrees: list, add, open, remove after reviewing ignored files | Partial (adding from the form) | `phase10b/04–07` | PHASE10B §4 |
| Conflicts: use one side, abort a stopped operation | Partial (merge and rebase natively; the rest by real-Git tests) | `phase10b/08–13` | PHASE10B §5 |
| AI review of the staged, uncommitted or outgoing change; commit drafts | Partial (outgoing, secret refusal, size limits, non-JSON reply and Stop by tests) | `phase10b/14–24` | PHASE10B §6 |
| AI review of one commit, a branch against another, editor code; a pull request's branch | Partial (the pull request needs gh and GitHub; the pickers' pop-ups by tests) | `phase10b/25–33` | PHASE10B §7 |
| Asking before Push or Publish sends commits to a remote's recorded default branch or a branch named for the repository | Partial (names with bidirectional controls and an unreadable record by tests) | `phase10b/34–44` | PHASE10B §8 |
| Repository awareness: one wording for branch, detached HEAD, changes and upstream on every surface; the linked-worktree mark | Partial (tooltips, and the project summary for a detached HEAD, by tests) | `phase10b/45–55` | PHASE10B §9 |
| Repository identity check before an operation | Moved to 10C: it compares with what a task or approval recorded (task provenance) | — | PHASE10B §9; roadmap §5b |
| Commit identity: the author Git would record and where it comes from, signing and remotes, the problems Git would hit, and corrections asked for, in Source Control, Connections and the Command Center | Partial (the fallback address read through the Accessibility tree, since Git's guess names this computer; focus by tests) | `phase10b/56–71` | PHASE10B §10 |
| GitHub accounts: label, assign to workspaces or repositories, and show which one each request and push uses; adding and removing typed at the prompt | Native, four appearances (a fake gh with synthetic accounts; real accounts need a sign-in, which is not authorized) | `phase10b/83–90` | PHASE10B §12 |
| Several repositories per workspace: the repositories in a workspace folder listed by reading folders only, one opened at a time, and History, Issues and the reviews reading the one opened | Partial (the Terminal mark needs a pinned folder, which nothing can pin now; limits and drive folders by tests) | `phase10b/72–82` | PHASE10B §11 |
| Pull requests, read-only: a workspace from the Command Center and Source Control, read as the repository's account; filters, the page, checks with the required ones, changes side by side; untrusted text kept inert | Native, four appearances, against a mocked provider (a fake gh with synthetic pull requests; no real remote) | `phase10b/91–97` | PHASE10B §13 |
| Pull requests, review actions (security-sensitive: Glyph's first change to GitHub): comment, approve, request changes, request reviewers, merge. Each goes through a confirmation that names the account, the repository, the head commit and the exact text. One typed native command runs as a named account from `/`, reads the head again before acting, and a merge carries `--match-head-commit` | Native, the confirmation in four appearances; publishing, the head check and the merge in Carbon, against a mocked provider (no real remote). 18 mutations caught | `phase10b/98–99` | PHASE10B §14 |
| Pull requests, creating (security-sensitive: it changes GitHub): regular and draft, from *New pull request* or the branch review's *Create in Glyph…*. Only for a branch GitHub has, in the same repository, with nothing to push or pull. The confirmation names the account, both branches, the head commit and the exact text. The folder is read again before one typed native command runs `gh pr create` as a named account from `/`. gh cannot bind the head commit, a limit stated in §15 | Native in Carbon against a mocked provider (no real remote): the confirmation, a refusal after the branch moved, creation and the duplicate refusal. 14 mutations caught | `phase10b/100–102` | PHASE10B §15 |
| Pull requests, checking one out in its own worktree (security-sensitive: untrusted code on disk): at the head the person read, fetched from `refs/pull/N/head`; every Git step with hooks, fsmonitor and submodules off; the folder taken out of language-server trust before it has files (a new native command, `lsp_trust_exclude`, main window only) | Real Git: a pull request carrying husky-style hooks ran none of them; without the options, Git ran two. Native in Carbon: a pull request whose husky-style hooks would leave marks was checked out with none run, the folder was excluded in the trust store, and a moved head checked out nothing. 11 mutations caught | `phase10b/103–105` | PHASE10B §16 |
| Pull requests, conversations on the code (security-sensitive: it changes GitHub): read by a new native command with one fixed GraphQL query (`connection_gh_pr_threads`, main window only), from outside the repository; listed in *Discussion* and placed under their lines in *Files*; a comment on a line, replies, resolving and unresolving, each through the composer's confirmation | Rust: the read runs one fixed query from `/`; a reply or resolution reads the conversation again, and publishes nothing when it changed or belongs to another pull request; a comment on a line names the reviewed head. Real gh 2.92.0, offline: an `@file` value went as literal text, the file unread. Native in Carbon: conversations under their lines, a comment on a line published at the reviewed head, and a resolution refused after a new comment. 23 mutations caught | `phase10b/106–108` | PHASE10B §17 |
| Shell report keys (security-sensitive): each shell gets a key, and once it has reported with it, unkeyed folder, command, SSH, command-line and context reports are ignored. Other `husk` requests are offered with a button. Plain-text requests and four dead commands are gone | Native in real zsh: forged folder, end, `remote;0` and `open` ignored or offered, `husk open` acts, the SSH stand-in stays remote. fish and PowerShell were checked by reading and the script tests only. 20 mutations caught | `design/review/phase11/20-forged-reports-ignored-open-offered.png`, `21-forged-end-cannot-end-ssh.png` | PHASE11 §7, PRODUCTION_GUARD A8 |

### Context Bar, Logs, Settings

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Context Bar: readiness against result, provenance, entry popovers | Partial (display modes and workspace pins by tests) | `phase08c/30–33` | PHASE08C |
| Context Bar pin order | Tests (native reordering not yet verified) | — | PHASE10A §13 |
| Context Bar: local AWS, Google Cloud, Terraform, Azure, Oracle Cloud, virtualenv and Conda context | Native, four appearances (fish and PowerShell emitters checked by structure only) | `phase10d/01–06` | PHASE10D §1 |
| Beautiful Logs chrome, four appearances | Native | `phase08c/18-*`; `phase10a/28` | PHASE08C; PHASE10A §14 |
| Logs search, structure, export, sources | Not started (10D) | — | PHASE08C |
| Settings shell, ranked search, saved ticks; Light and AMOLED | Native | `phase08a/settings/`; `phase10a/23` | PHASE08A; PHASE10A §12 |

### Connections, clipboard, updater, remote

| Feature | Status | Evidence | Source |
|---|---|---|---|
| Settings › Connections (detection only) | Native | `phase08b/completion/03–05` | PHASE08B |
| Clipboard vault: encryption at rest, migration, fail closed, Clear confirmation | Native | `phase08b/clipboard/`, `phase08b/completion/16` | clipboard/README; PHASE08B |
| Windows Credential Manager; Linux Secret Service | Unverified; Blocked | — | clipboard/README; PHASE09 §9 |
| Dev builds never update; updater fixtures | Tests | — | PHASE06 §6; WORKFLOW |
| Signed upgrade | Blocked (release credentials) | — | HANDOFF Open gates |
| SSH and SFTP | Unverified (needs an SSH fixture) | `phase08c/14–15` (layout only) | PHASE08C; CAPABILITY_MATRIX |

## 4. Four appearances

| Surface | Carbon, Graphite, AMOLED Black and Light |
|---|---|
| CORE shell, Ask Glyph, Files and Working Set | `phase10a/19-theme-core-*.png` |
| Terminal, editor, Source Control, Command Center | `phase10a/22-theme-surfaces-*.png` |
| Ask Glyph Details | `phase10a/12-ask-glyph-details-*.png` |
| Sidebar after its refinement | `phase10a/20-sidebar-after-*.png`, composite `21` |
| Logs; Settings yield; Language servers | composites `phase10a/28`, `31`, `36` |
| AI review (§6, §7) | `phase10b/14–15` and `25–29` Carbon; `21–23` and `30–32` Graphite, AMOLED, Light |
| Settings in Light and AMOLED | `phase10a/23` |
| Tab sizing, with compact density | `tabs/06-sizing-appearances.png` |
| Tab indicators and overflow, with compact density | `tabs/11-indicators-overflow-appearances.png` |
| Commit identity (§10) | `phase10b/66–69` |
| Several repositories in one folder (§11) | `phase10b/78–82` |
| Command failure notification (PHASE11 §9) | `phase11/07–11` |
| Context Bar: local cloud, Terraform and Python context (PHASE10D §1) | `phase10d/01` |

No four-appearance evidence yet for: the Task Mode card and strip, the unsaved dialog, checkpoints, worktrees and conflicts, and the Context Bar beyond its local configuration values.

## 5. Recordings

| File | Shows |
|---|---|
| `phase07/recordings/*.mp4` (with timing files) | terminal to chat, a fixture send, Escape cancelling, sidebar hide and show, the paired reveal |
| `phase08a/recordings/*.mov` | Studio theme preview and Cancel; letter spacing applied |
| `phase08b/recordings/*.mov` | paired open, close and resize; Task Mode with the fixture; keyboard width |
| `phase10a/recordings/ask-glyph-*.mp4` | switching, searching and resizing conversations; streaming, docked and full; a detached Save note |
| `phase06b/recordings/06b-keyboard-interactions.mp4` | keyboard interactions (stop-motion) |

None yet for 10B or the tab work: their checks are captured as stills.

## 6. Known defects and limitations

The full lists are in each phase document. The ones most likely to matter on return:

- **Tabs** (TAB_MANAGEMENT §11):
  - Tabs in one folder share a title, so with many of them the navigator's rows look alike. Their footer, hints and recent order still tell them apart.
  - Reduced motion and agents or remote sessions in a bulk close are verified by tests only.
  - Fixed during the work, among others: tabs never shrank; close buttons were all named "Close tab"; ⌘1–9 ignored the visual order; Ctrl+Tab did nothing from fields; docked chats could follow the wrong terminal after a restart; titles and hand-given names were lost across restarts and reopening; focus was lost after a tab-menu question.
- **AI execution safety** (PRODUCTION_GUARD §4 and §7):
  - The six interim fixes are in (2026-12-24): the Pilot asks for every step over SSH and names where it runs; the follow-up keeps the conversation's model; Explain and Suggest keep output that may hold a secret local; auto-apply sends hooks, credentials, CI, infrastructure and build files to review; and the active pane follows the keyboard.
  - Still open, for 10C: Ask Glyph's Run command and Suggest command's Run show the command but not where it runs, and Suggest's Run has no checks at all; approvals carry no Kubernetes, cloud or Terraform facts and survive a context switch; protection is inferred from names; CLI agents inherit credentials (restricted 2026-12-31, PHASE10C §19); MCP servers spawn on every send (fixed 2026-12-31, PHASE10C §18).
  - Remote Diagnose cannot start in an interactive SSH session: Glyph sees `ssh` as still running and reports a busy terminal. It fails closed; a usable remote Diagnose needs verified remote targets (10D).
  - Over SSH the Pilot's prompt gives the model the last local folder when the remote shell reports none (10D).
  - Closing Suggest command leaves the keyboard nowhere (older).
- **Focus Mode** (FOCUS_MODE §5):
  - Panes under 20 columns keep their last grid (the scrollback guard).
  - A shell now starts at its pane's measured size (fixed 2026-12-24). A split pane in a background tab is measured only when shown, so its shell still starts at 80×24 and can show zsh's `%` mark.
  - The Windows and Linux controls, the review cue and window dragging are verified by tests only.
  - The Focus Capsule (FOCUS_MODE §6): the traffic lights stay where macOS puts them, about 8 px above the capsule's centre line. Hover, the focus ring and compact density are verified by tests only.
- **Editor command palette** (seen in PHASE10B §7): F1 highlights its row in Monaco's default blue, not a CORE colour.
- **Git** (PHASE10B): merges and rebases start only in the terminal; checkpoints copy untracked, non-ignored files such as `.env` into the object store; a pull request is reviewed as the local branch against its fetched base; asking before a push covers Glyph's own Push and Publish, not pushes typed in the terminal, and knows a remote's default only from the clone's `refs/remotes/<remote>/HEAD`.
- **Language servers** (PHASE10A §17): no remote servers; Kotlin is alpha and runs its build plugins; servers write caches to the user profile; clangd's index goes stale after a rename.
- **Capability limits** (CAPABILITY_MATRIX): `read_file` and `write_file` accept any absolute path; one workspace root; approval queues and the AI edit queue are lost on restart; CLI agents only plan.
- **Security items left open** (PHASE09 §3, §8): Linux secrets in a 0600 file, MCP secrets detected by variable name only. The CSP and per-window command access are done (PHASE11).
- **Wording**: about 200 strings still say Husk (PHASE06 §8).

## 7. Outstanding manual verification

- **Needs a real pointer:** hover row actions and reply actions; dragging to Manual width; LSP hover tooltips; Context Bar Move left and right; a right-click inside a partial editor selection; tab widths holding while tabs are closed with the pointer, and the tooltip on a cut-off tab title. The test driver has no secondary click and cannot hover.
- **Needs a real AI provider:** Task Mode in each appearance; *apply all* and Undo; the automatic checkpoint before AI edits; a fix sent from an AI review; AI-driven search; the model-switch review.
- **Needs credentials or accounts:** the signed-upgrade lab; real GitHub accounts, gh and pull requests; Windows Credential Manager.
- **Needs other platforms or hardware:** a real Dock quit, logout and restart; Windows and Linux generally.
- **Accessibility:** VoiceOver, IME, 200% zoom, the system's Reduce Motion, focus rings, a manual Tab-order pass.
- **Operator reviews still open:** the 08A visual review, the 10A review, the theme switch through the Settings select.

## 8. Security and performance

**Security, fixed during the run** (PHASE09 §3–§4, PHASE10A §17, PHASE10B):
- Keychain access limited to Glyph's own service.
- An approval gate, a cleared environment and a size bound for MCP servers.
- Bounded gh and Git lookups; crash reports scrubbed; no global gitconfig writes; paste escapes stripped; multi-line commands refused where Glyph runs them.
- Language servers only in trusted folders, never the home folder or `/`, with credential-free environments.
- Glyph's Git ignores another repository's `GIT_*` variables.
- AI review sends nothing before the press, withholds files that may hold secrets, and shows only findings that quote what was sent.
- Push and Publish ask before sending commits to a remote's recorded default branch or a named branch. The check is read again when the button is pressed, and a check that fails stops the push. Names with bidirectional controls are spelled out, and Git name fields no longer autocorrect (`release` had become `Release`).
- Repositories found inside a workspace folder are listed from folder reads alone; Git runs only in the one opened, since a repository's own config can name programs that even a status read runs (PHASE10B §11). The home folder, the folders above it and folders of drives are not searched.
- **Terminal output could run commands** (critical, confirmed natively): the bridge's `husk cp`, which any displayed text could trigger, typed a command line into the shell, and its push form typed any local file into the terminal. It is removed (PHASE11 §7). The other bridge requests (open, preview, notify, diff) still come from output; none runs a command.
- A GitHub account chosen for a repository is used only for its own host: a gh command that names another host is refused before any token is read (PHASE10B §12).
- Seven call sites sent arguments Tauri ignored, so Git operations ran with a 20-second timeout and the jobs log was appended again every second. Fixed, and a test fails on any such key (PHASE11 §8).
- Per-window command access and a strict content security policy (PHASE11): browser pages, remote origins and the detached Ask window reach no secret, file, process, terminal or MCP command; scripts come only from the app, and eval is refused. Settings' grant still follows its imports.
- For the Phase 12 audit: Production Guard is a mandatory security gate. The paths, gaps and enforceable boundaries are in [PRODUCTION_GUARD](PRODUCTION_GUARD.md).
- Glyph's own status read (Source Control's 10-second read, the status bar and Project Lens) now turns a repository's `core.fsmonitor` and hooks off, as the Rust patch and checkpoint commands do. For the Phase 12 audit: clean filters still run, since turning them off would make Git LFS files read as changed (PHASE10B §11).

**Incidents** (all contained and documented):
- Phase 06 captures that showed clipboard text and other windows were deleted, never committed.
- A Ports capture listing real processes was discarded (08C).
- The JetBrains Kotlin server and Maven wrote into the real profile during 10A; those files were removed and the harness fixed.

**Performance** (debug builds; release not measured):
- Window open: 3.4–3.8 s.
- Memory: 139–143 MB RSS.
- Recordings: frame intervals p50 17.3 ms and p99 31.3 ms (PHASE08B).
- First language-server diagnostics: 0.1 s for clangd to 14.8 s for a cold rust-analyzer, and 77 s for Kotlin.
- Not measured: very large logs, file trees or repositories.

## 9. Real-world validation (Phase 11)

Not started. The roadmap's acceptance projects are React and TypeScript web, Rust and Tauri, Kotlin Android, Python and Go, infrastructure automation, a multi-service repository, and Git and multi-agent workflows. Each will run in an isolated copy, never against your own repositories.

## 10. Pending decisions

From the handoff:
1. The uncommitted Home surface in the parent checkout.
2. Removing the synthetic saved fix `fixture-fix-1` from the sandbox's storage.
3. Linux clipboard history and secrets.
4. From PHASE09 §8: Windows and Linux Ctrl chords; `SSH_AUTH_SOCK` for MCP servers; Recall reading a custom `HISTFILE`.
5. Pane conversations grouped under "Elsewhere" after a layout reset.
6. Claude Code shown as "Installed (sign-in not checked)".
7. Resolved 2026-12-24: GitHub accounts per workspace or repository were approved as the Git Identity Manager (HANDOFF, Approved decisions). It never switches the global `gh` account.
8. Production Guard: in Production protected, workflows offer no Run, even ones the person wrote; the alternative is an explicit approval for each run (PHASE10C §14, on `ws/guard`, not yet integrated).

Recorded elsewhere: Carbon as the default for new installs (Graphite remains the default, PHASE06 §8); naming clearance and the repository migration (GLYPH_REPOSITORY_MIGRATION).
