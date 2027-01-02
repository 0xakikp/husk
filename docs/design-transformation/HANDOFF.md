# Glyph · Floating Islands · development handoff

## Search, Recall and the Context panel · 2027-01-02

Claude has finished the search redesign, the Context panel removal and the review of the earlier work. The last application change is `571c6b8` on `design/transformation`. This handoff and its evidence are the documentation commit after it. Development has stopped for the owner's review. Release operations remain suspended.

[Compare before and after](../../design/review/unified-search/index.html) or [read the findings and measurements](../../design/review/unified-search/README.md).

| Resume point | State |
| --- | --- |
| Development checkout | `$HOME/husk/design-lab.local` on `design/transformation`. Run `git status --short --branch` and `git log -1 --oneline` for the handoff revision. |
| Owner’s checkout | `$HOME/husk` on `main` at `821c07c`, with separate uncommitted Home work. It was not touched. |
| Specialist work | Four specialists and one further reviewer worked on Command Center, Recall, the Context panel and quality. All of it is integrated and no process of theirs is left. |
| Preview | The isolated Glyph Dev sandbox is running the final build: Carbon, 1280 × 800, the original six tabs, Files, a 130 × 23 terminal. |

### What changed

| Commit | Change |
| --- | --- |
| `35ed509`, `6d2f9c6`, `a73b3c2` | Command Center and Recall share one floating dialog: the search row, results and footer on one surface. `SearchIslands` is gone. |
| `c254bf7`, `300b8fa` | Saved history that does not exist reads as empty. Genuine failures still warn. zsh's escaped bytes read back as typed. |
| `fc2e73f`, `910c390` | The Context panel is gone. What only it showed is in the project line in Ask Glyph. An SSH project is read once, not on every render. |
| `2cfc69a`, `b13dff0` | Corrections to the earlier work: notification focus, deep folder indentation, new tab placement, the Notes header at narrow widths. |
| `aefeb26`, `571c6b8` | Corrections from the native and independent reviews: row ends, scroll position, short windows, selectable error text, filters reached by keyboard. |

### Decisions

- **The search row never moves.** The dialog's top edge is fixed at 14% of the window and its height follows the content. Centring it would move the field under the caret while typing.
- **A file's place is the shortest folder that tells it apart** from the other rows in view. The full path stays in the tooltip, the accessible name and the Actions view.
- **The second action left the row.** It is in Actions, with the same keys, and is announced as the row's description.
- **The list always keeps its scrollbar's lane** (`overflow-y: scroll`). `scrollbar-gutter: stable` is not equivalent in WebKit: it sizes an idle gutter for the wider platform scrollbar.
- **The Context panel was removed, not redesigned.** All but the project reading was already shown elsewhere. [Where each item went](../../design/review/unified-search/README.md#where-the-context-panels-content-went)
- **Nothing is migrated.** The panel's open state was never saved. `husk.workspaceDock.height` belongs to Notes, Logs, Docker and Kubernetes as well, and keeps its value.

### For the owner to decide

- With AI turned off, the detected stack and scripts are not shown anywhere. Outside Focus Mode, the review count is not visible while Ask Glyph is closed.
- When four terminals close within six seconds, the oldest shell ends early because only three are kept. Its notice can still offer Undo. This predates the redesign.
- The explanation of how long a closed terminal is kept sits behind the duration button on its notice.

### Verification

- **Automated, at `571c6b8`:** TypeScript passed. Vitest passed 7,944 tests across 486 files. Ten conditional cases skipped, as before: eight need a real language server, and two belong to the shell not in use. Rust passed all 376 library tests. The startup budget passed at 275.7 KB for the entry and 939.0 KB for the application chunk.
- **Native, in the sandbox:** staging never ran a command. Checks covered focus return, a genuine history failure and its Retry, notifications and their expiry, and both dialogs in three themes, at small sizes, in Focus Mode and in compact density with monochrome icons, motion off and a wallpaper. At 1280 × 800 the terminal went from 130 × 16 with the panel open to 130 × 23.
- **Memory:** no regression. Repeated opens build up memory in both the earlier and the current build until WebKit collects it. [Figures and limits](../../design/review/unified-search/README.md#memory)
- **Safety:** no change to capabilities, dependencies, versions, workflows or icons. Production Guard, Kubernetes, Docker, SSH, AI approval and crash-reporting code is untouched. All fixtures were synthetic and no real history was read.

### Open

- **Hands-on checks.** Spoken VoiceOver output, pointer dragging, the focus ring in a foreground window, Cmd+Period, and an SSH project in the native app.
- **Platforms.** Windows and Linux, and OS-level reduced motion, increased contrast and forced colors.
- **A flaky Rust test.** `a_checkpoint_changes_nothing_the_person_works_with` failed once in this phase and passed on every rerun. `create()` in `git_checkpoint.rs` stamps the clock and `list()` reads the commit's own time, so they can differ by one second. The file was not changed.
- **Unused code.** `src/terminal/projectActions.ts` and `src/shell/Inspector.tsx` have no importers. `WorkspaceIdentity.tsx` has its own copy of the home folder hook.
- **The composer's automatic project reading has no check for AI being off.** It follows the workspace inspection setting in Settings → Agents and sends nothing to a provider. For an SSH project it reads over SSH.
- **Fish and PowerShell history** are not read by Recall.

### Measuring this app in the background

WebKit stops painting a window that other windows cover or that is hidden. Animations then never finish and memory builds up until the window shows again. Keep part of the sandbox visible for any capture, timing or memory run, and check it before and after. A window on the current Space can still be fully covered.

The sections below record earlier milestones in reverse order. Their branch heads, preview states and next actions describe the dates of those reviews, and where they mention the Context panel it has since been removed.

## Incoming state at `72374d0` · 2027-01-02

Claude owns the next implementation phase. Codex and its specialists have finished. The development worktree was clean at `ca92beb`, the published native-review checkpoint. The last application change is `3466a41`. This handoff is the documentation-only commit immediately after `ca92beb`. The next search redesign and Context panel removal are deferred. Release operations remain suspended.

| Resume point | State |
| --- | --- |
| Development checkout | `$HOME/husk/design-lab.local` on `design/transformation`, tracking `origin/design/transformation`. Run `git status --short --branch` and `git log -1 --oneline` here for the handoff revision. |
| Owner’s checkout | `$HOME/husk` on `main` at `821c07c` contains separate uncommitted Home work, including untracked files. That checkout belongs to the owner. |
| Specialist work | All current changes and evidence are integrated. The historical `ws/context` tip `8be17a0` is patch-equivalent to the integrated `b915b08`. It has no pending patch. |
| Preview | The isolated Glyph Dev sandbox is running. Its last verified state was Carbon, Ready, 1280 × 800, the original six tabs, Files and default Context, with a 130 × 16 terminal. The original accent, comfortable density and animations are restored. |

### Integrated work

- `b4c2869`, `4ab56c8` and `153aad9` cover the left floating navigation dock, workspace tabs, status bar layout, 184px default Context panel and the cold-start terminal font fix. The terminal ruler retains command and failure markers. Shared scrollbars paint a 4px idle thumb in a fixed hit area. Carbon, Pitch Black and Light are selectable. Saved Graphite preferences migrate to Carbon. [Shell, scrollbar and theme evidence](../../design/review/floating-islands-refinement/README.md)
- `7143304` adds shared notification capsules, related-message stacks with individual Undo and dismiss actions, independently visible warnings and errors, and the sliding Outline / Working Set selector. Terminal retention and expiry still follow the underlying operation. [Notification and selector evidence](../../design/review/floating-islands-refinement/signature/README.md)
- `3466a41` implements the previously approved Direction A search islands. Command Center keeps its highlighted row visible after reranking. Recall stages the exact selection in the editable terminal line. Native QA checked the line before and after staging, confirmed both execution markers stayed absent, and opened the AI review without submitting any history. [Search evidence](../../design/review/floating-islands-refinement/search/README.md)

### Verification and open issues

The last integrated run passed TypeScript, 7,873 frontend tests and all 367 tests in the existing Rust library test binary. Eight opt-in real-language-server cases and two shell-specific cases were skipped. The final debug sandbox passed its startup budget at 275.7 KB for the entry and 945.7 KB for the application chunk. The gallery contains 53 matched pairs. This transfer changes only the handoff and reuses those results. [Native comparison gallery](../../design/review/floating-islands-refinement/index.html)

- **Hands-on interaction.** Still open are spoken VoiceOver announcements, visible foreground focus rings, pointer clicks in the search gap and outside the dialogs, dragging the terminal thumb and Context divider, tab reordering, and touch input. Automated keyboard and accessibility checks passed. The background macOS window could not establish physical pointer delivery.
- **Platform and performance.** Windows and Linux rendering, OS-level reduced motion, increased contrast, forced colors and scrollbar visibility still need native review. After the long-output workload, main-process memory sampled about 152 MiB versus 124 MiB at baseline. A fresh restored preview sampled about 128 MiB. Sustained growth, renderer/GPU memory and frame pacing under streaming output remain unmeasured.
- **Earlier product defects.** The standing list includes the Windows path-separator issue in the unsaved-file check before Git worktree removal and quit-protection gaps on Windows and Linux. Those items were outside the visual pass. [Earlier defects and limitations](#10-known-defects-limitations-technical-debt-and-outstanding-work)

## Floating search islands

Direction A is implemented in `3466a41` on `design/transformation`. The baseline is `605fba3`, which includes the Signature Notifications and Outline / Working Set refinements. The release hold continues. [Compare Command Center and Recall](../../design/review/floating-islands-refinement/index.html#command-results-Carbon) or [read the native verification](../../design/review/floating-islands-refinement/search/README.md).

- Both dialogs share a 600 × 52px search capsule and a separately elevated results surface with 16px corners and a 7px gap. In compact density the capsule is 48px tall with 15px type. At a 420px window width both surfaces measure 396px. The field keeps its position while results change. The existing Focus Mode capsule retains its own opening position.
- Native capture exposed a selected Command Center row above the visible list after reranking. The list now reveals that row on query changes and during automatic selection. A regression checks that updates arriving while someone scrolls leave their position alone. On all three themes the selected row spanned screen y188–228 within list bounds y161–682 in the standard 1280 × 800 window.
- In the isolated Relay sandbox, Arrow Down changed the selected Recall result. Enter placed that command byte-for-byte on an initially empty zsh editing line. Neither test command executed. Ctrl+C cleared the line. QA exercised history filtering, unavailable history, Retry, a visible loading state, Copy and the explicit Ask AI review. The sandbox used local fixture history and sent no provider request.
- An offscreen WebKit check hit-tested three points across each gap in both densities and all three themes. All 36 points belonged to the corresponding dialog. The same check measured 160ms entrances with animation enabled and the near-zero duration used for motion-off. A separate 20-case WebKit sweep at four sizes kept the Recall footer reachable down to 420 × 280, including a selected 2,890-character command, an expanded reviewed AI sample and error recovery. The native accessibility tree and component regressions cover input focus, list selection, busy state and announcements. Spoken VoiceOver output and foreground pointer delivery remain hands-on checks.
- The consolidated frontend regression passed 7,873 tests across 484 files. The ten existing conditional cases were skipped. TypeScript passed, along with all 367 tests in the existing Rust library test binary. The final integrated sandbox passed its startup budgets at 275.7 KB for the entry and 945.7 KB for the application chunk.

The native search review contains 16 matched pairs, 11 supplemental screenshots and one recording. The full gallery now has 53 matched pairs. All matched captures use the final wrapper. The supplemental loading, stage-only and AI-review captures came from the preceding integrated build, before the two scroll corrections. At 420 × 360, keyboard focus brought the Recall Save command… control into the visible lower island. The restored preview is Ready in Carbon at 1280 × 800 with the original six tabs, Files, default Context and a 130-column, 16-row terminal. The original accent, comfortable density and animations are restored.

## Signature Notifications and the Outline selector

The owner approved this addendum at `20373b3`. The integrated implementation is `7143304` on `design/transformation`. The release hold continues. [Compare the notifications and selector in the native gallery](../../design/review/floating-islands-refinement/index.html#stack-Carbon) or [read the native interaction evidence](../../design/review/floating-islands-refinement/signature/README.md).

- Notifications use the shared floating capsule in the main and Settings windows. Related terminal closes, clipboard copies and recoverable Vault captures display the latest item and a +N control for older items. Warnings and errors have independent cards. The duration button on a live terminal close reveals the full retention explanation and reopen shortcut. Expanding the stack reveals each original action and dismiss control.
- In the native sandbox, three staggered closes collapsed behind +2. QA expanded them, used the middle Undo to reopen only that terminal, dismissed another without reopening it, and used the remaining Undo independently. The close notice still disappears after six seconds. A regression with two separately closed shells dismissed one notice, expired the other, reopened the second live shell and observed the first shell terminate at its original deadline. Announcements include each action label when the notice arrives. Expanding history adds no second announcement.
- Outline / Working Set uses a two-segment pill and a sliding selection. Labels are 13px with 12px available in constrained docks. Native AX verified Right, Left, Home, End and wrapping. At the minimum 240px dock width, the selected tab carries the identity and leaves room for the two action targets. An offscreen WebKit sweep checked every dock width from 240 to 420px, with three UI fonts and both densities. The 288px default retains its full identity capsule. The left navigation and status bar keep their Phase C positions.
- The native accessibility tree measured the single-line close notification at 258 × 46 points, with 26-point-tall Undo and dismiss controls. An independent 420px-wide WebKit fixture also measured the card at 46px tall. A warning with an unbroken 132-character string and two long actions wrapped inside the card. Motion-off and reduced-motion rules disable the notification and selector transitions. The native report includes recordings of the selector and notification disclosure. Native accessibility confirmed keyboard focus. VoiceOver speech and a separately visible focus ring in a foreground window remain hands-on checks.

The addendum contributes 16 matched pairs to the gallery, for 37 overall. Its report contains 39 scrubbed screenshots and two native recordings. The final app was left Ready in Carbon with the original six tabs, Files and default Context at 1280 × 800 (130 columns × 16 rows).

The full frontend regression passed 7,870 tests across 484 files, with the ten existing conditional cases skipped. TypeScript passed. The existing Rust library test binary passed all 367 tests. The final integrated sandbox passed the startup bundle budgets at 275.6 KB for the entry and 946.3 KB for the application chunk.

## Phase C implementation and Phase D native review

The owner approved Phase B at `407e8bb`. The visual implementation is `4ab56c8` and the cold-start font correction is `153aad9` on `origin/design/transformation`. Release operations remain suspended. The parent checkout retains the owner's separate work.

[Open the native comparison gallery](../../design/review/floating-islands-refinement/index.html) or [read the measurements, fixture instructions and accessibility checklist](../../design/review/floating-islands-refinement/README.md). The Phase B baseline and Phase C builds used the same synthetic Relay workspace in the isolated Glyph Dev app. Both the normal 1× and physical 2× screens were checked. Docker and Kubernetes used offline CLI stand-ins. The text brief arrived without the three referenced screenshot files.

- Carbon, Pitch Black and Light are the three selectable appearances. A saved Graphite preference opened in Carbon on native startup. Tests cover native configuration, detached chrome, partial appearance presets and versioned backup import, including preservation of unrelated preferences. The Light terminal and editor use white backgrounds.
- Context defaults to 184px and retains manually saved dock heights. The reviewer verified a saved 267px dock and then measured both default layouts after clearing only the sandbox fixture preference. Complete task text, provider and model information, local inspection status and both actions are visible at 1280 × 800. Other docks retain their separate sizing.
- The terminal rail keeps scrollback browsing, retained command positions, failures and return-to-origin. Native capture confirms the idle track blends into the terminal and the thumb paints at 4px. Named scroll regions share a fixed interactive gutter. Tab layout, selected-tab keyboard entry, Files, Settings, Ask, menus and status controls received focused changes.
- At 1280 × 800, Files open and Context closed stayed at 130 columns × 23 rows. Hiding Files changed from 162 × 23 to 163 × 23. Opening default Context changed from 130 × 15 to 130 × 16. At 1440 × 900 the corresponding default Context grid changed from 153 × 17 to 153 × 20, with 153 × 27 closed. Native QA also found a restored terminal that opened at 108 columns while the selected font was loading. The fix waits for WebKit to return the selected bundled font face and refits retained panes when a slow load completes. Three independent cold launches subsequently reported 130 × 23 with 7 × 27 pixel cells before any input or window resize. One used the custom wallpaper and two used the restored Carbon profile.
- TypeScript passed. The final full Vitest run passed 7,867 tests across 484 files. Ten conditional cases skipped, including eight real-language-server cases and two shell-specific prompt-hook cases. The Rust library passed all 367 tests offline. No dependency, icon, version or release configuration changed.

The 21 matched pairs cover all requested surfaces, ten open tabs, compact layouts, a physical 2× screen and the separately verified 267px saved height. On a 12,600-line synthetic output run the rail supported keyboard browsing and focus return. The 500-file fixture exposed every row. After the large-output workload, a six-second sample of the main process showed about 152 MiB RSS versus 124 MiB before, and 1.0% versus 5.5% of one CPU core. These samples exclude WebKit and GPU processes. Longer-term memory, pointer dragging and VoiceOver remain open checks. Native keyboard input resized Context from 184 to 204 points and back. The report lists the focused-window, trackpad and OS accessibility checks still needing hands-on verification. The separate 500-message React check measured 515ms median mount and 5.4ms to append message 501. It excludes native layout and paint.

The operator's next step is visual review of the integrated native app. The Phase B handoff below is historical.

## Approved Phase B visual checkpoint

The owner authorized the Floating Islands preview on `design/transformation` at `e9d3e66`. Release operations remain suspended. The historical handoff below describes the incoming state. The parent main checkout retains the owner's uncommitted Home work.

The lead verified local and remote HEAD, both worktrees, dependencies and resource availability. Baseline TypeScript passed, Vitest passed 7,851 tests across 483 files (10 tests skipped), and Rust passed all 367 library tests. The eight real LSP cases require an explicitly configured server harness. Of the two prompt-hook cases, the kubeconfig case exercises Bash and the context case exercises zsh. The opposing shell skips each case. The team reviewed all 32 earlier native captures and collected matching 1280 × 800 sandbox references before editing.

The integrated implementation is `b4c2869`. Four specialists covered navigation and Files, tabs and workspace, operational surfaces, and independent quality review. They worked in batches with the lead coordinating the shared materials and shell geometry. The reviewer caught an indistinct focus ring on the selected destination. The final build places the ring in the dock gutter. TypeScript passed and the full frontend regression passed 7,853 tests across 483 files, with the same 10 skips. The final Rust regression passed all 367 library tests. The 16 reviewed PNGs carry the generic RGB profile with EXIF and text metadata removed. Two new interaction cases cover user-colored tabs and Context header ownership.

Inspect the [native before-and-after pairs, responsive captures and terminal measurements](../../design/review/floating-islands-preview/README.md). At 1280 × 800 the standard Files layout retained 130 columns and 23 rows. The hidden sidebar costs one column relative to the baseline. An open Context dock costs one terminal row and recovers the 40px duplicate header in its own content area. Native checks covered four themes, split terminals, Files, a file tab, Settings, Working Set, Session Outline, docked and maximized Ask Glyph, labels, wallpaper and minimum-window folding. A visible keyboard focus ring, pointer interactions, VoiceOver, high-DPI displays, custom wallpaper and the full performance/appearance matrix still need hands-on review.

The sandbox app is left running at 1280 × 800 in Graphite with Files and Context open. It uses the synthetic Relay profile, with the wallpaper hidden for comparison. No AI fixture server or infrastructure service was started. The next action is the owner's visual decision. Phase C and release operations remain on hold.

## Incoming handoff at e9d3e66

Written for the fresh Codex session that takes over development and visual refinement. It is self-contained: everything below can be checked against the repository without this session's transcript. The previous live record, with its history, decisions and pending items, is kept verbatim in [HANDOFF_ARCHIVE_2026-12.md](HANDOFF_ARCHIVE_2026-12.md). The shared rules every agent follows are in [AGENTS.md](../../AGENTS.md); read them first.

## 0. Read this first

- **State.** Glyph 1.0.0 is prepared but **not released**: the operator approved the release on 2027-01-01 and suspended it the same day, before any release operation ran. Nothing was merged into `main`, renamed, tagged, built for release, drafted or published, and no production workflow was dispatched after the hold. The hold stands until the operator explicitly re-authorizes publication (§12).
- **Where.** Branch `design/transformation` in the worktree `design-lab.local` inside the parent checkout (`$HOME/husk/design-lab.local` on the operator's Mac). Work only there (§2). The last implementation commit is `787fac0`; the commit carrying this handoff follows it, and `origin/design/transformation` is at the same head after the push.
- **What happened since the hold.** The three release corrections (crash reporting opt-in, Kubernetes read-only allowlist, exact SSH targets) and a visual refinement programme across the whole shell: the semantic colour and icon system, the floating navigation rail, unified sidebars and panel headers, the shell gaps, the contextual panel with the Working Set, Settings and the infrastructure views on one scale, a motion pass, Command Center entries in every context menu, folder silver, the selected tab's Signature treatment, capsule headers and seam grips (§3).
- **Verification.** TypeScript clean, Vitest and Rust suites green at `787fac0` (§9), a consolidated native review in the sandbox across the four appearances with screenshots in `design/review/visual-refinement-2027-01-02/`. What is not verified is listed in §9.4 and §10; nothing there is claimed from code reading alone.
- **Next.** The owner has chosen a future visual direction, "Floating Islands" (§13). It is documented only. Codex implements it from the owner's detailed brief and visual reference, which are not in this repository yet. Until that brief arrives, there is no approved design work in flight; the hold and the boundaries in §12 and §14 apply.

## 1. Project and stack

Glyph (formerly HUSK) is a desktop terminal workspace: terminals with shell integration, a file explorer and editor, Git and pull requests, remote hosts over SSH and SFTP, Docker, Kubernetes and Tailscale views, notes, a timeline, workflows, a command centre, and Ask Glyph, an AI assistant bound by an execution policy.

| Layer | Technology | Where |
|---|---|---|
| Desktop shell | Tauri 2 (`tauri = "2"` with the `unstable` feature; Tauri CLI 2.11.x), plugins: opener, http, clipboard-manager, dialog, window-state, process, updater | `src-tauri/` |
| Native code | Rust, 41 source files: PTY and shells, SSH and SFTP, Git checkpoints and patches, secrets, the Production Guard's path canonicalisation, language servers, MCP, ports and port forwarding, Tailscale, the timeline store (SQLite), vitals, per-window command access, channel delivery, the quit hook, the dev profile | `src-tauri/src/` |
| Front end | React 19, TypeScript 5.8, Vite 7, 1,124 `.ts`/`.tsx` files | `src/` |
| Terminal | `@xterm/xterm` 6 with the fit and search addons; one PTY per pane; shell integration scripts for zsh, bash, fish and PowerShell | `src/Terminal.tsx`, `src/terminal/`, `src-tauri/src/pty.rs`, `shell*.rs`, `src-tauri/src/scripts/` |
| Editor | Monaco 0.55 (+ monaco-vim), a custom language-server bridge | `src/editor/`, `src/lsp/` |
| UI primitives | Radix UI (menus, dialogs, switches, tooltips), Hugeicons (stroke icons), Tailwind v4 utilities where they already were; most styling is plain CSS per component on shared tokens | `src/components/`, `src/styles/` |
| Tests | Vitest 4 (happy-dom), source-reading contract tests for CSS and capabilities, Rust unit tests | `*.test.ts(x)` beside the code, `src-tauri/src/**/tests` |
| Package manager | pnpm (`pnpm-lock.yaml`); package `huskv2`, version 1.0.0 | `package.json` |

Windows: `main` (the workspace), `settings` (a separate Settings window) and `ask-husk` (the detached Ask Glyph window). Each gets only the commands its code reaches (§8).

Identifiers stay HUSK's for compatibility: bundle identifier `com.akikp.husk`, the `husk` executable, `~/.husk` for configuration and state, the keychain service names, the updater key and the MSI upgrade code. `src/releaseIdentity.test.ts` pins them. The product name, icons and visible text are Glyph.

## 2. Repository, branches, worktrees and the final commit

- **Repository:** `0xakikp/husk` on GitHub (public). Pushing `design/transformation` there is authorized; nothing else is (§12).
- **Parent checkout:** `$HOME/husk` on `main` at `821c07c` (HUSK 0.8.17). It holds the operator's **uncommitted Home work** (`src/home/`, `work/`, changes to `App.tsx`, `JobsDialog.tsx`, `GeneralFile.tsx`, `AppHeader`, `DialogHost.tsx`, `lib.rs`, `vitals.rs`, a new `storage.rs`). **Never** pull, reset, clean, stash, build or edit there. Pulling `main` there later collides with its untracked `src/home/`; that work must be set aside first, by the operator.
- **Working worktree:** `$HOME/husk/design-lab.local`, branch `design/transformation`, 422 commits ahead of `main`, linear history, every workstream joined by fast-forward. The parent's `*.local` ignore rule hides it. Open this folder directly; do not `cd` to the parent.
- **Final commits:** `787fac0` fix(remote): the last implementation commit. Before it, `04dcbe5` (seam grips) was the head the consolidated build and native review ran on; the Vitest re-run and the Rust suite ran at `787fac0` (§9).
- **Historical specialist branches.** Their changes are integrated. Most tips are ancestors of `design/transformation`. The local `ws/context` patch was cherry-picked as `b915b08`. Only the parent and development worktrees are registered at takeover.
- **Commit identity:** the branch's commits are authored as the operator's GitHub no-reply identity with no agent trailers. Follow the operator's instruction on attribution; do not add trailers on your own.

## 3. Completed phases and recent changes

### 3.1 Phases (documents in this folder)

| Phase | What | Record |
|---|---|---|
| 00–05 | Baseline, studies, the CORE design reference | [BASELINE](BASELINE.md), [CORE](CORE.md), [PHASE05](PHASE05.md) |
| 06, 06B | Production integration of the design; the CORE experience restored structurally | [PHASE06](PHASE06.md), [PHASE06B](PHASE06B.md) |
| 07 | Experience matrix, Ask Glyph, motion | [PHASE07](PHASE07.md), [EXPERIENCE_MATRIX](EXPERIENCE_MATRIX.md) |
| 08A–08C | Settings and the Appearance Studio; clipboard privacy, the right dock and the Working Set; About and refinements | [PHASE08A](PHASE08A.md), [PHASE08B](PHASE08B.md), [PHASE08C](PHASE08C.md) |
| 09 | Security and platform hardening; the capability matrix | [PHASE09](PHASE09.md), [CAPABILITY_MATRIX](CAPABILITY_MATRIX.md) |
| 10A–10E | Suggestions, Recall, failed command blocks, language servers, AI edits as one change, Task Mode (10A); Git checkpoints, worktrees, conflicts, review, identity, the native pull request experience (10B); the Production Guard enforcement, task provenance, MCP on demand, signed-in CLIs, orchestration core (10C); local cloud and Terraform context, the developer browser (10D); 10E (local model management) has no brief and never started | [PHASE10A](PHASE10A.md) … [PHASE10D_BROWSER](PHASE10D_BROWSER.md), [PHASE10E](PHASE10E.md) |
| 11 | Per-window command access, strict content security policy, terminal output treated as untrusted, the failure notification | [PHASE11](PHASE11.md) |
| 12 | Audit: findings, corrections, the readiness verdict; the independent Astra audit is not declared complete here | [PHASE12_AUDIT](PHASE12_AUDIT.md) |
| 13 | Release preparation (authorized 2027-01-01, then suspended): version 1.0.0, Glyph's name and icons, release notes, CI validation on macOS, Linux and Windows, the migration order | [GLYPH_REPOSITORY_MIGRATION](GLYPH_REPOSITORY_MIGRATION.md), [../release-notes/1.0.0.md](../release-notes/1.0.0.md) |
| Tab management, Focus Mode, Production Guard | Accepted intermediate checkpoints and the mandatory security requirement | [TAB_MANAGEMENT](TAB_MANAGEMENT.md), [FOCUS_MODE](FOCUS_MODE.md), [PRODUCTION_GUARD](PRODUCTION_GUARD.md) |

[RETURN_REVIEW.md](RETURN_REVIEW.md) is the review package by feature; [ACCEPTANCE.md](ACCEPTANCE.md) the hands-on checklist.

### 3.2 Since the release hold (2027-01-01 and 2027-01-02, oldest first)

**Release corrections (done before the hold was declared, kept):**
- `299166c` Crash reporting is opt-in: no saved choice means off; a HUSK choice under the same key is kept.
- `861f7d4` Kubernetes read-only is one allowlist before both native runners (get, describe, logs, top, events, explain, api-resources, api-versions, version, `auth can-i`/`whoami`, read-only `config` subcommands). It limits what Glyph runs, not what the credentials allow, and terminal commands are outside it; the view says so.
- `a057603` Remote files are reached through the exact SSH target: a canonical label `[user@]host[:port][ via jump]` resolved to explicit `-l`, `-p`, `-J` (and a remembered `-i`) before `ssh` runs, validated natively (`src/remote/remoteTarget.ts`, `src-tauri/src/remote.rs`). A command Glyph can't reproduce (`-F`, most `-o`, control sockets) leaves the terminal remote with no file target, and Ask Glyph says why.

**Shared rules (lead):** `014809e` one chrome type scale and the rail icon size; `4753605` the restrained semantic colour system (§4.5) with `src/styles/semanticColor.test.ts` measuring contrast and usage; `103de5c` type-role settlements and the shared action hover.

**Intelligence and search (`9cbb06b`…`db7408f`):** replies render tables, nested lists, rules and real headings; one reading, empty and error state in every Ask window; the chats list and conversation history on the shared sidebar row; one quiet Ask header with a worded Restore while maximized; the composer's menus on shared floating rows; Command Center results carry their feature's hue; Recall entries slate with worded outcomes and bounded long commands (insert only, never run); the Session Outline on slate with status inks beside shapes.

**Workspace, three phases (`0669c32`…`7992892`):** the navigation rail as one floating inset card (48px, 8px from the window edge, 40px targets, 20px icons, four groups, Settings at the bottom, each destination's hue quiet at rest and full on hover, focus or when open; `src/sidebar/railGeometry.ts` holds the shared edge); the workspace identity (mark, name, place line); one content edge, fixed Git and pin columns and one row voice for every sidebar (Files, Source Control, Remotes, Notes, Timeline, Workflows, Tools); tabs led by their kind's icon in its hue in one 14px box; Home's changed files listed as the Working Set does; one gap between the rail, the sidebar, the well and the contextual panel (`--shell-gap`, 8px, 4px under 900px, hairline edges per appearance, no shadows, seams drawn under hover, focus or drag, Focus Mode full bleed); the Working Set moved out of the Files sidebar into the contextual panel, one `<SessionOutline>` with two views, Outline and Working Set, on a tablist whose choice persists (`husk.sessionOutline.view`), off by default, 240–420px, yielding to a right-docked Ask chat; the rail's active accent key removed (a deepened fill and the full-hue icon mark the open destination); PanelHeader titles small and strong on a neutral plate with each panel's hue on the glyph. Addendum `0ca4c61`…`02921c9`: the side-docked Ask chat parted from the terminal by the shell gap (`DOCK_GAP` in `src/terminal/chatWidth.ts`), focus handed to the selected tab when the panel hides with no terminal in front, the retired `husk.workingSet.height` key removed at start, "Show Working Set" in the files hue, the open Dev Tools mode as the shared selected row.

**Settings and operational tools (`723de6f`…`aa0589b`):** the Icons preference, Semantic (default) or Monochrome (`interfaceIcons`, applied as `html[data-icons]` like density, offered in the Appearance Studio, the Command Center and the terminal's Appearance submenu); Settings on the shared scale with feature hues on page and section glyphs only and no hex literal; Source Control's rows as the Working Set's with lavender identity glyphs; Remotes, Docker, Kubernetes, Tailscale, SFTP and port forwards on one heading, row, chip, badge, banner and empty-state treatment with cyan identity glyphs and state dots beside their words. Presentation only: command building, confirmations, refusals, the read-only allowlist and the Production Guard are unchanged.

**Lead follow-through:** `45a400e` merged and diff inks as Git tokens; `dd032e7` SFTP's disconnected state as a hollow ring, not a colour alone; `999aa19` Pitch Black's active rail item keeps its hue; `a31b799`, `54c8744` the shared tooltip at 12px and menu and context-menu items at 13px (`src/components/PrecisionMenus.test.ts` pins them); `e4900a3` every interaction timing in the 120–220ms band; `f801d6c` the contextual panel's tabs on the action hover.

**Folder silver (`48f270a`, operator note of 2027-01-02):** a `--glyph-icon-folder` token (soft silver on the dark appearances, slate on Light, 4.5:1 or better) replaces the Files hue on the tree's folders and Graphite's override, SFTP folders, Home's Open folder and workspace rows, the Ask composer's workspace scope and folder menu items and the detached chat's folder. Home's changed-file rows and the Working Set's file rows take the tree's neutral slate. The rail's Files destination, the Files capsule, file tabs, the Focus capsule, Settings and the Command Center keep the Files hue as the destination's colour; Notes' sand folders are unchanged. `semanticColor.test.ts` refuses any folder rule on the Files hue.

**The selected tab (`13f3135`, then `9371d62`, operator notes of 2027-01-02):** the regression: the selected tab painted the window canvas to run into the well, and the shell-gaps change gave the well its own raised surface, so the selected terminal tab read as a near-black stub on Graphite and Carbon. A first pass used an accent-tinted surface with one underline; the operator chose the Signature direction instead: every tab kind selects with a surface halfway between the well and the chrome surface (`color-mix(in srgb, var(--bg) 50%, var(--chrome-surface))`), so it joins the content below without the notch, under a short accent indicator above the label (17×2px at `top: 1px`, present on every chip at opacity 0 and scaled to 0.6, shown on the selected one through one transition on `--glyph-change`, instant under reduced motion), with no underline. Pitch Black keeps its faint accent selection (`--pitch-selection`) because its well and bar are both black. Custom accents reach only the indicator. A user-coloured tab keeps its spine and shows no indicator. `src/shell/TabBar.test.ts` pins all of it.

**Context menus (`ab58110`…`d0d0eed`, operator brief of 2027-01-02):** "Command Center…" (⌘K / Ctrl+K, `aria-keyshortcuts`) ends every context menu that has a place for it, after a separator: the terminal body, pane header, split divider, the tab strip and its tabs, Files rows, the editor, Notes, the Workflows library, Remotes, SFTP, Source Control rows and the Tools hub, through one `CommandCenterContext` (`src/shell/menuShortcuts.ts`) that carries App's existing handler. The terminal body's History entry is "Search command history…" with its Ctrl+R hint; the pane header and the active terminal tab offer it through `openTerminalHistory` in the terminal registry, the shortcut's own path. No key handling changed; a menu closes before its handler runs. Not added, by design: the Ask tab's per-conversation More menu, the composer's note-capture menu and dialogs.

**Motion pass (`b7710cb`…`d2fe9af`, operator brief of 2027-01-02):** on the three shared timings only (press 120ms, change 160ms, panel 220ms; instant under reduced motion and Animations off): the rail's icon magnifies on hover (1.12) and compresses on press (0.94) without moving its neighbours or the terminal; one selection indicator slides between destinations and fades with the panel; selected sidebar rows fade in; optional navigation labels (`husk.sidebar.labels`, off by default; a toggle above Settings and a Command Center command) widen the rail card to 160px in one step, refuse with the narrow toast when the terminal would lose its minimum, never expand in the compact overlay and keep tooltips closed; the shared tooltip fades with a 2px offset and no zoom; the compact sheet leaves as it came; the seam's accent line fades; the rail's More menu ends with "Command Center…". `src/shell/SidebarHost.motion.test.ts` holds the contract (token durations only, transform, opacity and colour only, pointer-only hover, reduced-motion guards). Deliberate exception: the docked panel still closes immediately so the terminal refits once.

**Capsule headers and seam grips (`69f76ad`…`04dcbe5`, operator brief of 2027-01-02, "Floating Capsule"):** the rail reaches the Command Center through the shared opener; `PanelHeader` renders a compact, left-aligned identity capsule (`.panel-header-identity`: the panel's icon in its hue and its name on a small raised material) with discreet right-aligned controls, and falls back to the icon alone when the header's controls need the room (`titleWhenTruncated` keeps the name as the tooltip); the rules are scoped to the sidebar body, the Session Outline, the Context panel and the Ask composer's title; a new `--shell-capsule` material in `src/shell/Precision.css` (the Focus capsule's material on the dark appearances; on Light a 9% ink mix over the surface, measured 1.19–1.52 against the panel surfaces); the Session Outline's header is a PanelHeader with the Outline / Working Set tablist as a segmented group on the right; the Context panel's capsule reads "Context"; the Ask composer's `h2` is the capsule with the mint mark; the bottom dock's own header is transparent with no capsule; dialog headers, sidebar sheets, the detached chat window and section headings are unchanged (no pills inside ordinary content). Every resize seam carries a 2×24px grip at rest (`--glyph-edge`), the accent and a 3× scale under hover, active, focus or drag, with forced-colours rules (`src/App.css`, `:where()` rules so panel CSS keeps precedence); pane dividers inside the well are excluded.

**Test contract (`787fac0`, 2027-01-02):** the full regression at `04dcbe5` found one failure left by `a057603`: `src/windowCommands.test.ts` reads command names from `invoke("…")` calls, and the SSH change routed every remote file command through one helper, so the Settings window looked granted fifteen commands its code could not reach. The scanner now reads `remoteCall<T>("…")` too, and `ssh_file_properties`, used only by the Files explorer's Properties dialog, moved to `src/remote/remoteFileProperties.ts`: the Settings window reaches `remoteFs.ts` through the quit guard's unsaved-files path and is granted exactly those fifteen, not the explorer's.

## 4. Design system

### 4.1 Files

| File | Holds |
|---|---|
| `src/styles/geometry.css` | The scale: type sizes and weights, control heights, row heights, radii, icon boxes, spacing steps. Every shell measurement comes from here. |
| `src/styles/glyph.css` | Glyph's materials per appearance (canvas, surface, raised, edges, inks), the identity hues, the neutral icon inks, the folder token, motion tokens, capsule tokens, the Git inks, the side-row and chip tokens, and the `html[data-icons="mono"]` rule that turns every hue slate. |
| `src/styles/carbonTheme.css` | The HUSK-era variables (`--bg`, `--bg-2`, `--bg-elev`, `--chrome-surface`, `--chrome-accent`, `--text-strong`, `--text-muted`, …) mapped onto the Glyph materials, so older component CSS follows the theme. |
| `src/styles/appearanceThemes.css` | Per-appearance overrides, including Pitch Black's `--pitch-selection` and its active-rail and selected-tab exceptions. |
| `src/styles/motion.css`, `motion.ts` | Motion tokens and helpers; `html[data-motion="off"]` and `prefers-reduced-motion` make every transition instant. |
| `src/styles/terminalTheme.ts`, `src/styles/code-highlight.css` | Terminal ANSI palettes and syntax colours. Outside the semantic system by rule. |
| `src/shell/GlyphCarbonShell.css` | The shell's rules (rail, sidebar, tabs, capsules). Every selector starts with `:root[data-glyph]`; no hex literal; `src/shell/SidebarPresentation.styles.test.ts` and siblings pin the contract. |
| `src/shell/Precision.css` | Shell layout tokens: `--shell-gap`, `--shell-capsule`, dock margins. |
| `src/App.css` | Cross-cutting rules such as the seam grips and forced-colours fallbacks. |
| Contract tests | `src/styles/semanticColor.test.ts` (hue contrast ≥ 4.5:1 on every appearance; hues only on `color`, `fill` and `stroke`; status never by colour alone; no folder rule on the Files hue), `glyphAppearances.test.ts`, `carbonTheme.test.ts`, `motion.test.ts`, `src/shell/SidebarHost.motion.test.ts`, `src/shell/TabBar.test.ts`, `src/components/PrecisionMenus.test.ts`. Run them after any style change. |

### 4.2 Appearances and materials

Four appearances, chosen in Settings › Appearance, the Command Center ("Theme: …") or the terminal's Appearance submenu. New installations open in Carbon.

| Appearance | Canvas | Surface | Raised | Notes |
|---|---|---|---|---|
| Carbon | `#101213` | `#1c1f20` | `#282c2d` | default |
| Graphite | `#101317` | `#171c22` | `#202730` | cooler; a per-type file palette in the tree |
| Pitch Black | `#000` | `#000` | `#171a1e` | AMOLED; edges are the only separation; its own file artwork; `--pitch-selection` = 8% accent over the canvas |
| Light | `#fafbfc` | `#f1f3f6` | `#e8edf2` | opaque: no wallpaper by design |

The root carries `data-glyph`, `data-icons` (`mono` for Monochrome), `data-density` (`compact` or comfortable, set by `src/settings/windowChrome.ts`), `data-motion="off"` when animations are off, and `data-chrome="borderless"` for the window chrome mode. Wallpapers (built-in or a local image up to 50 MB, with blur and opacity) show through the well and the gaps on the dark appearances; panels stay opaque.

### 4.3 Accent, type, spacing

- **Accent:** one user accent (`--chrome-accent`) from the Appearance Studio's presets or colour well. It marks selection (selected rows, the tab indicator, the rail's open destination fill, focus rings, seam hover) and primary actions. Identity hues never depend on it.
- **Type:** the interface font is a preference (Theme, Geist, Inter or System); the terminal font is its own preference (Iosevka by default, `src/styles/fonts.ts`). Roles on the scale: panel titles small and strong (12/600), section headings meta strong (11/600), sidebar rows 13px, menu and context-menu items 13px, tooltips 12px, shortcut hints 11px meta ink, Settings page titles 26px over row copy, Settings sections 15/600, Recall 13px mono with a 3-line clamp.
- **Spacing and sizes:** the shell gap 8px (4px under 900px); sidebar content edge 8px plus a 16/15px row inset; tree rows 31/26px, tool rows 32/28px, pinned and recent rows 48/44px (comfortable/compact); controls 32/30px, small actions 28px; the rail card 48px with 40px targets and 20px icons, 160px with labels; capsules on `--glyph-capsule*` (37px and 30px tall in the two densities, 6px inset); the Focus capsule 37px on the header's centre line. Compact tightens rows, tabs and the explorer, never the type.

### 4.4 Motion

Three timings only: `--glyph-press` 120ms, `--glyph-change` 160ms, `--glyph-panel` 220ms, on `--glyph-ease`. Transitions touch transform, opacity and colour only, so layout never shifts and the terminal never refits on hover. Hover effects sit under `@media (hover: hover)`. Reduced motion (system) and Animations off (`data-motion="off"`) make everything instant; `animationend` still fires for code that waits on it.

### 4.5 Colour and icons

- **Six identity hues** for icon glyphs only: `--glyph-hue-glyph` (mint: Ask Glyph, AI marks), `--glyph-hue-files` (blue: the Files destination, file tabs, the editor), `--glyph-hue-scm` (lavender: Source Control, Git), `--glyph-hue-connect` (cyan: Remotes, SFTP, Docker, Kubernetes, Tailscale, the Tools hub's infrastructure), `--glyph-hue-flow` (sage: Workflows), `--glyph-hue-notes` (sand: Notes and the Vault). Each is quiet at rest and full on hover, focus or when active, and measures at least 4.5:1 on every appearance.
- **Neutral inks** for everything else: `--glyph-icon-neutral`, `--glyph-icon-strong`, `--glyph-icon-faint`; folders in `--glyph-icon-folder` (silver on dark, slate on Light).
- **Status** (success, warning, failure, running) keeps its own inks and is always paired with a shape or a word: ticks, crosses, dashes, dots beside words, Git letters (M, A, D, U, !, ?) in colour. Git status colours and the Git inks (`--glyph-git-*`, merged and diff inks) are separate from the identity hues.
- **Monochrome** (`html[data-icons="mono"]`) turns every identity hue slate; folders, Git letters, status dots and the accent are unchanged. The header's Ask Glyph mark keeps its mint under Monochrome today (observed in the review; decide whether the brand mark is exempt).
- **Never** touched by this system: terminal ANSI colours, syntax highlighting, user-selected terminal palettes, user-coloured tabs and custom agent accents.
- Icons are Hugeicons stroke glyphs at one weight, 20px in the rail, 16px in panel capsules, 14px in tabs and rows, drawn with `currentColor` so the rules above decide the colour.

### 4.6 Shared components

| Component | File | Notes |
|---|---|---|
| Panel header (capsule) | `src/shell/PanelHeader.tsx`, `PanelHeader.css` | Icon + title capsule, context slot, right-aligned actions; `titleWhenTruncated` |
| Context menu | `src/components/HuskContextMenu.tsx` | `HuskContextMenuItem` with the `shortcut` slot (`HuskContextMenuShortcut`); 13px rows |
| Tooltip | `src/components/ui/tooltip.css` (+ the Tooltip component beside it) | 12px, fade + 2px offset |
| Toasts | `src/toast/` | |
| Sidebar rows and headings | tokens in `glyph.css`, rules in `SidebarHost.css` and each sidebar's CSS | one row voice, fixed Git and pin columns |
| Segmented groups, chips, badges, plates | rules in `GlyphCarbonShell.css`, `Precision.css` and the infrastructure views' CSS | chip buttons vs raised hover; empty-state plates |
| Explorer entry icon | `src/explorer/ExplorerEntryIcon.tsx`, `.css` | file-type artwork per appearance, folder token |

## 5. Source map: where each major UI component lives

| Component | Files |
|---|---|
| App root, layout, dialogs | `src/App.tsx`, `src/App.css`, `src/main.tsx`, `src/shell/DialogHost.tsx`, `src/shell/WorkspacePanels.tsx` (the well, the contextual panel portal, the bottom dock), `src/shell/WorkspaceDock.tsx`, `workspaceDockLayout.ts` |
| Title bar | `src/shell/AppHeader.tsx`, `AppHeader.css` (crumbs, "Jump to…", the Ask Glyph toggle, Side by side) |
| Navigation rail | `src/sidebar/SidebarRail.tsx`, `SidebarRail.css`, `railGeometry.ts`, `railLabels.ts` |
| Sidebar host, seams, compact sheet | `src/shell/SidebarHost.tsx`, `SidebarHost.css`, `sidebarYield.ts`, `useCompactWorkspace.ts`, `inputOwnership.ts`, `shortcutScope.ts` |
| Workspace identity | `src/shell/WorkspaceIdentity.tsx`, `WorkspaceFooter.tsx` |
| Tabs | `src/shell/TabBar.tsx`, `TabBar.css`, `tabOrder.ts`, `tabIndicators.ts`, `tabHistory.ts`, `bulkClose.ts`, `CloseTabsDialog.tsx`, `src/useTerminalTabs.ts` |
| Terminal panes | `src/Terminal.tsx`, `src/TerminalStack.tsx`, `src/terminalPanes.tsx`, `src/terminal/registry.ts` (pane registry; `openTerminalHistory`), `TerminalPaneHeader.tsx`, `paneRestore.ts`, `paneUtils.ts`, `terminalOptions.ts`, `TerminalWelcome.tsx`, `TerminalSessionNotice.tsx`, `TerminalNavigation.tsx`, `TerminalLogs.tsx` |
| Context Bar (status under the terminal) | `src/terminal/TerminalBottomBar.tsx`, `.css`, `useTerminalContexts.ts` |
| Status bar | `src/statusbar/` |
| Focus Mode | `src/shell/FocusBar.tsx`, `FocusBar.css`, `FocusMode.css`, `focusMode.ts` |
| Search dialog shared by Command Center and Recall | `src/components/SearchDialog.tsx`, `SearchDialog.css` (surface, backdrop, search row, result row, footer, focus handling); tokens `--glyph-search-*` in `glyph.css` |
| Command Center | `src/command-palette/CommandPalette.tsx` and siblings (`useLauncherItems`, `sources`, `filePlace`, `shortcutHint`); commands registered in `src/App.tsx` |
| Recall (Ctrl+R) | `src/TerminalHistory.tsx`, `TerminalHistory.css`, `src/terminal/recall.ts`, `historySearch.ts`, `historyPresentation.ts`, `src/shellHistory.ts`, `src-tauri/src/shell_history.rs` |
| Session Outline and Working Set | `src/outline/SessionOutline.tsx`, `SessionOutline.css`, `outlineStore.ts`; `src/explorer/WorkingSet.tsx`, `WorkingSet.css` |
| Project status in Ask Glyph (replaced the Context panel) | `src/ai/ProjectLensSurface.tsx`, `projectLens.ts`, `remoteProjectLens.ts`, `projectLensSummary.ts` |
| Home | `src/home/HomeView.tsx`, `HomeContext.tsx` (the Home sidebar), `HomeParts.tsx`, `homeModel.ts`, `useHomeData.ts` and their CSS |
| Files | `src/explorer/` (FileExplorer, ExplorerEntryIcon, FileMenuInfo), `src/fs.ts` |
| Editor | `src/editor/` (EditorArea, unsavedFiles, dirtyStore), `src/shell/PersistentEditor.tsx`, `src/lsp/` |
| Ask Glyph, docked and full | `src/terminal/TerminalAiComposer.tsx`, `TerminalAiComposer.css`, `GlyphAskCarbon.css`, `chatWidth.ts`; `src/ai/` (ChatMessage, the broker, pending edits, session store, models and providers) |
| Ask Glyph, detached | `src/ai/ChatWindow.tsx`, `ChatWindow.css`, `useChatWindow.ts` |
| Source Control, pull requests, identity | `src/git/`, `src/connections/`, `src/github-issues/` |
| Remotes, SFTP, remote files | `src/remotes/` (sidebar, `SftpView.tsx`), `src/remote/` (`remoteFs.ts`, `remoteTarget.ts`, `remoteFileProperties.ts`, `store`) |
| Docker, Kubernetes, Tailscale, ports, tools | `src/docker/`, `src/kubernetes/`, `src/tailscale/`, `src/ports/`, `src/tools-hub/`, `src/dev-tools/`, `src/totp/` |
| Notes, Timeline, Workflows | `src/notes/`, `src/timeline/`, `src/workflows/` |
| Settings | `src/settings/SettingsPage.tsx`, `SettingsWindow.tsx`, `files/*` (one file per page), `studio/AppearanceStudio.tsx`, `preferences.ts`, `windowChrome.ts` |
| Production Guard | `src/guard/`, `src-tauri/src/guard_paths.rs` |
| Developer browser and previews | `src/browser/`, `src/preview/`, `src-tauri/src/browser.rs`, `browser/` |
| Onboarding, welcome, updater | `src/onboarding/`, `src/welcome/`, `src/updater.ts` |
| Native commands and windows | `src-tauri/src/lib.rs` (registration, window labels), `window_access.rs`, `channel_delivery.rs`, `src-tauri/capabilities/*.json`, `src-tauri/build.rs` (generates the main window's command set) |

## 6. Running, building, sandbox and testing

All commands run from the worktree root.

- **Install:** `pnpm install` (the postinstall copies icons).
- **Front end only:** `pnpm dev` (Vite). **Desktop app against a personal dev profile:** `scripts/glyph-dev.sh run` (builds and launches with an isolated profile; see [DEV_PROFILE.md](DEV_PROFILE.md) for the isolation contract). `pnpm tauri dev` also works and is what the operator uses; its watcher rebuilds and relaunches on any change under `src-tauri`, including capabilities and icons.
- **Sandbox for automation and evidence:** `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh build` (embeds the Vite build into `src-tauri/target/debug/husk`, records the binary's hash under `.glyph-dev/`), then `launch` and `status`. The profile lives in `/private/tmp/glyph-dev-sandbox` with a synthetic HOME (`home/projects/relay` and other fixture workspaces, `home/.husk/config.toml`). Quit it with ⌘Q through the driver (`design/phase06b/tools/sb.sh glyph key 12 cmd`); there is no `quit` subcommand. Add `GLYPH_DEV_SANDBOX_KEYSTORE=1` for the stand-in clipboard key.
- **Driver:** `design/phase06b/tools/sb.sh glyph key|text|click|press|focus|menu|scroll|find|names|focused|shot|frame|record`. It targets the sandbox process by pid and captures by window id; it never activates the window, so hover, focus rings and pointer drags cannot be exercised, and the first keystroke after an Accessibility `focus` was seen to be dropped once. Handy Accessibility names: the rail's destinations are checkboxes named as their labels ("Files", "Session outline", "Settings", …), tabs are radio buttons named by their titles, the header's "Ask Glyph" checkbox toggles the dock, "Split" / "Switch pane", "Close <tab>", "Close Terminal 2", "Show navigation labels" / "Hide navigation labels", the terminal's input is the text area "Terminal input", Command Center suggestions are static texts under the "Suggestions" list (the current theme's row ends with "current").
- **Fixtures:** the local AI fixture `node design/phase07/tools/fixture-ai.mjs 1234` (127.0.0.1 only, no model, no tool calls; the sandbox config points its `local` provider at it). The fake `docker` CLI and the other shims used in the infrastructure pass lived in a session scratchpad and are gone; recreate a shim on the sandbox HOME's PATH when a Docker check is needed. No real daemon, cluster, host, account or provider is ever used from the sandbox.
- **Checks:**
  - TypeScript: `node_modules/.bin/tsc --noEmit -p .`
  - Front end: `TZ=UTC node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=60000` (the suites assume UTC; two workers keep memory in check on the operator's Mac, where swap is usually near full). A path after `run` limits the run to those files.
  - Rust: `cd src-tauri && cargo test --lib`
  - Production build and the startup-bundle check: `pnpm build` (tsc, `vite build`, `node scripts/check-startup-bundle.mjs`).
  - CI: `.github/workflows/ci.yml` runs the checks for pull requests and `main`. The Release workflow exists; **do not dispatch it** (§12).
- **Before every push to `design/transformation`:** run the relevant tests, scan the new commits' added lines and messages for absolute personal paths, names, email addresses, tokens and scratch paths, check new PNGs for text chunks, and view new screenshots. Replace personal absolute paths in documents with `$HOME` or relative paths.

## 7. Terminal rendering and performance

- One xterm per pane with the fit addon; each pane is fitted on size changes and gets **one PTY resize per transition** (Focus Mode, sidebar hide, dock changes). A new shell starts at its pane's measured size; panes under 20 columns keep their last grid. Verified in the review: hiding the sidebar with ⌘B moved a pane from 130 to 163 columns and back, 23 lines throughout.
- Nothing in the shell animates layout: hover and selection effects use transform, opacity and colour, so the terminal never refits on hover; the docked panel closes without a transition so the terminal refits once.
- Scrollback is a preference (50,000 lines in the sandbox); erase, find (⌘F, the search addon), navigation of output blocks, failed-command blocks and Beautiful Logs run on the renderer's data, bounded (command blocks 2,000 rows / 64 KiB for AI attachments).
- Shell integration reports (folder, command end, exit status, SSH, context) carry a per-shell key; unkeyed reports are ignored once the shell has reported with its key, and a request from output is offered with a button, never acted on (PHASE11 §7). Terminal output is untrusted everywhere.
- Wallpapers: the terminal becomes transparent and the well shows the image on the dark appearances; Light stays opaque; local images are read off the main thread with a 50 MB limit.
- Polling that costs: the terminal bar's Git poll pauses while the window is hidden; remote Docker contexts poll every 20 seconds; pod logs refresh only while visible.
- The startup bundle check guards the entry's size (entry ≈ 274 KB, app ≈ 922 KB, no preloads at the last measured build); heavy views are lazy (`src/shell/lazy.tsx`).

## 8. Infrastructure safety, privacy and AI safeguards

- **Per-window command access:** each webview is granted only the commands its code reaches (`src-tauri/capabilities/*.json`, `window_access.rs`; `src/windowCommands.test.ts` computes the reach from the import graph and pins the grants; the detached chat window, which renders model output, reaches no secret, file, process, terminal or MCP command). A strict content security policy applies (PHASE11 §1–§4). Channel messages are delivered only to their own webview.
- **Production Guard** (`src/guard/`, [PRODUCTION_GUARD.md](PRODUCTION_GUARD.md), PHASE10C): every AI-originated or automated action goes through an environment policy (production protected, reviewed execution, trusted development), protection assigned explicitly by workspace, SSH host, Kubernetes context or cloud profile, never inferred from a name; approvals bound to the command, target, repository, worktree and HEAD; command classification is a supplementary safeguard, not a boundary; manual terminal use is left alone.
- **Ask Glyph:** nothing from the clipboard, a terminal or the workspace goes to a provider without the user's review; `workspace.read` refuses credential files, logs, exports, dumps and databases; the secret scanner redacts before sending; a recalled or suggested command is inserted, never run; edits apply as one reviewed change with Undo; MCP servers start on demand with approvals bound to their configuration; signed-in CLIs get only what they need and none starts where the workspace or terminal is production protected.
- **Remotes:** SSH passwords and passphrases are never stored; tunnels use `StrictHostKeyChecking=yes`; remote files are reached only through the exact target label; the Tailscale API key stays in native memory.
- **Docker and Kubernetes:** every Docker read and action runs under `--context=<name>` with the endpoint and the container re-inspected before an action; Stop, Start and Remove confirm with the context and effect; Kubernetes read-only is the allowlist in `861f7d4`.
- **Privacy:** crash reporting is opt-in (off unless chosen); clipboard history is encrypted at rest with a Clear action; the dev profile and the sandbox never touch the installed app's data (`~/.husk` of the real user, the keychain, real Git or SSH configuration).
- **Fixtures only:** the sandbox has a synthetic HOME, the local AI fixture and shims; no real infrastructure, daemon, cluster, host or cloud account is contacted from it.

## 9. Verification of the final state

### 9.1 Automated, at `787fac0` (and `04dcbe5` for the first full run)

| Check | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | clean |
| Vitest, full, at `04dcbe5` | 484 files: 482 passed, 1 failed, 1 skipped; 7,861 tests: 7,850 passed, 1 failed, 10 skipped. The failure was `windowCommands.test.ts` › "grants Settings exactly the commands its own code can call" (§3.2, fixed in `787fac0`). |
| Vitest, full, on `787fac0`'s tree (the run began seconds before the commit was recorded) | 484 files: 483 passed, 1 skipped; 7,861 tests: 7,851 passed, 10 skipped; 116 s with two workers |
| Vitest, targeted, at `787fac0` | window commands, explorer, remote, unsaved files, pending edits, action broker: 28 files, 361 tests passed |
| Rust (`cargo test --lib`) | 367 passed, 0 failed, 0 ignored |
| Skipped tests | 1 file and 10 tests, each by its own condition (verbose run on macOS): the real language-server harness `src/lsp/integration/servers.integration.test.ts`, 8 tests, runs only with `GLYPH_LSP_SERVERS`; `src/terminal/kubeconfigCapture.test.ts` › "'/bin/zsh' prompt metadata › captures after user prompt hooks without changing their final status" and `src/terminal/contextCapture.test.ts` › "'/bin/bash' isolated context emission › captures after registered user precmd hooks without changing their order", which run only for the zsh integration file. Nothing is skipped by a bare `.skip`. |
| Privacy scan of the new commits | clean (added lines, messages, authors, PNG chunks) |
| Author | every commit on the branch: Aki Kp, no trailers |

The earlier integration runs of the visual programme (each at its integration head, all green): the addendum 56 files / 631 tests; folder silver and the tab fix 27 / 273; the tab revision 12 / 120; the context menus 71 / 844; the motion pass 66 / 699; the capsule pass 141 / 1,818.

### 9.2 Native, in the sandbox (built from `04dcbe5`, fixtures only)

Evidence: `design/review/visual-refinement-2027-01-02/` (32 captures, each described in its README). Verified by looking at the captures, not by reading code:

- **Tabs:** the selected terminal, editor, Settings and Ask Glyph tabs in Graphite; the selected terminal tab in Carbon, Light and Pitch Black, with and without a wallpaper; compact density keeps the indicator. Sampled surfaces: Graphite tab `#14171d` over bar `#1e242b` and well `#101217`; Carbon `#17181a` / `#212525` / `#101214`; Pitch Black `#0b100b` / `#060608` / `#000`; Light `#f5f7f9` / `#f7f9fa` / `#fafbfc`.
- **Capsule headers:** Files, Source Control, Remotes, Tools, Workflows, Notes, Timeline (icon-only), the Session Outline (icon-only at the default width, segmented Outline / Working Set), the Context panel, the Ask dock ("Chats" and "Ask Glyph"), in Graphite, Carbon and Light; Files and the Session Outline in Pitch Black.
- **Folders, Home, Command Center, Recall:** folder silver in the tree, Home and the Ask composer's scope; Command Center hues; Recall's slate icons and worded failure; Home's Git letter.
- **Rail labels, seams:** labels on at 160px in Graphite and Light; seam grips at rest on the sidebar and contextual-panel seams in all four appearances.
- **Context menus:** the terminal body menu in Graphite and Light with both new entries and their hints.
- **Monochrome, compact, wallpaper off:** through the Appearance Studio's live preview (cancelled afterwards) and "Hide wallpaper".
- **Terminal behaviour:** typing reaches the shell; ⌘B refits the pane (130 → 163 → 130 columns); Split adds a pane with the divider inside the well and "Switch pane"; ⌘F opens Find in the focused pane; ⌘K opens the Command Center; Ctrl+R opens Recall; Escape returns.
- **Working Set and Session Outline:** both views, the Git letter on the open file, beside a split terminal.

### 9.3 Earlier native evidence that still stands

The release corrections' native checks (Docker against the fake CLI, the Kubernetes "Read only" disclosure, the SSH target refusal toast) and the specialists' own native passes are recorded in the archive and in `design/review/` (`production-guard/`, `phase10a/`, `phase12/`, …).

### 9.4 Not verified natively

- Anything that needs the pointer or the key window: the rail's hover magnification and press compression, tooltip motion, the sliding selection indicator, the tab indicator's transition, seam grips under hover, focus rings, dragging a seam. Their CSS contracts are tested (`SidebarHost.motion.test.ts`, `TabBar.test.ts`, `semanticColor.test.ts`).
- Recall in Light (the shortcut was sent while the terminal did not hold focus; Recall is verified in Graphite).
- Custom accent presets on the tab indicator (tests only); a user-coloured tab (tests only).
- Reduced motion natively (tests only; the attribute path and the media query are both covered).
- Windows and Linux rendering of any of this; VoiceOver announcements; forced-colours mode.
- The Timeline's capsule with the recording dot under every appearance (seen in Graphite only).
- The operator's own running development app was not driven; a passive capture of it is not part of the repository.
- The archive's "Outstanding native interaction checks" and "Pending decisions" remain as listed there.

## 10. Known defects, limitations, technical debt and outstanding work

**Judgement calls from the visual programme, for the operator to confirm or reverse:**
- The Light `--shell-capsule` material is a 9% ink mix (contrast 1.19–1.52 against panel surfaces); the operator has not seen it.
- Capsules are 37px comfortable and 30px compact; the Timeline's and the contextual panel's capsules fall back to the icon at their default widths (the name returns above about 327px in the contextual panel).
- The Ask composer's capsule title is 12px; the dock seam's focus colour is `--chrome-accent`.
- The docked panel closes with no transition (deliberate); splitting a terminal re-checks the labels' room only on the next well resize; the labels toggle is icon-only; labels beside a side-docked Ask chat around 1200px wide can push the chat to its overlay layout.
- The header's Ask Glyph mark stays mint under Monochrome.
- Pitch Black's active-rail override in `appearanceThemes.css` may be redundant now that the rail owns its selection; Home keeps some off-scale page sizes by design.
- Folder silver: Notes' sand folders, the Focus capsule, file tabs and the rail keep their hues (decided, §3.2); a different call is a one-token change.
- The tab design and the capsule treatment are not final until the operator has seen them in their own build.

**Defects and limitations carried from before (documented in the product where they apply):**
- Command classification reads text: a safeguard, not a boundary. AI CLIs keep their own permission settings. Podman connections can't be assigned protection. Kubernetes pins the context name, not the API server. Secret values are fetched into the webview for the redacted view. Logs are fetched by pod name. Suggest sends the visible terminal output without a preview. Chat history has no retention limit.
- Remote files: an ssh command with `-F`, most `-o` options or a control socket gives a remote terminal with no file target. Remote Diagnose cannot start in an interactive SSH session.
- Windows: the unsaved-file check before removing a Git worktree compares `/` paths; end-of-session quit protection is not available on Windows and Linux; Linux saved clipboard history and secrets fall back to the 0600 file (no Secret Service).
- Installers are not code-signed or notarized; `.deb` and `.rpm` installs don't update in the app; the NSIS setup installs beside an existing HUSK; the naming conflicts in the migration record have no legal clearance.
- Tree rows keep native `title` tooltips; the reply code blocks' diff colours and custom-agent accent colours stay outside the semantic system; `.popout-review` keeps a hex fallback; the Session Outline's running dot keeps its own keyframe.
- The developer browser's rows 5, 6, 9, 10 and 14–18 of PHASE10D_BROWSER §10 need a second native run.
- Phase 11's acceptance projects need an engine authorized for the run; real-remote GitHub verification has no authorized test account; Phase 10E has no brief.

**Technical debt worth knowing:**
- Two CSS generations coexist: the HUSK-era variables (`--bg`, `--chrome-*`, `--text-*`) mapped in `carbonTheme.css` and the Glyph tokens in `glyph.css`. New rules use Glyph tokens; older component CSS still reads the mapped variables. Do not add a third.
- `src/App.tsx` is large and owns most Command Center commands, shortcuts and window-level wiring.
- The import-graph scanner in `windowCommands.test.ts` knows four call shapes (`invoke`, `mutate`, `command: "x_cli"`, `remoteCall`); a new indirection for native calls needs a line there, or the grant test reports drift.
- Source-reading CSS tests pin selectors and tokens; a restyle must update them deliberately rather than loosen them.
- The sandbox fixtures for Docker and the other shims are not in the repository.

**Outstanding work (none in flight):** the owner's Floating Islands brief (§13); the operator's hands-on review of the visual programme; the pending decisions in the archive; release, when re-authorized (§12).

## 11. Decisions and why

- **Tokens only, hues on glyphs only, status never by colour alone.** One place to change a colour; contrast measured by a test; Monochrome and forced colours fall out of the rules instead of needing their own palettes.
- **Folders are structure, not a feature.** A blue folder competed with the Files destination and with selection; silver lets selection, file-type palettes, Pitch Black's artwork and the Git letters carry the meaning.
- **The selected tab joins the well under a short indicator.** The canvas-coloured tab that used to "run into" the well stopped working once the well got its own surface; a tinted block read as a button; the operator chose the small indicator and a surface that belongs to both the bar and the content. Pitch Black keeps a faint fill because black on black has nothing to join.
- **One floating rail card, no accent key.** The key and the hue fought for the same job; the fill plus the full hue say "open" without a second colour.
- **The Working Set lives in the contextual panel, not the Files sidebar.** It is a per-session view, useful beside the editor, Home, Ask and Settings, and the tree wanted the whole sidebar height.
- **Capsule headers everywhere a panel has an identity, nowhere inside content.** The Focus capsule already set the language; dialogs, sheets, section headings and the detached window keep plain headers so pills do not multiply.
- **Context menus end with "Command Center…" after a separator; Recall only where a terminal is active.** One place to look, no duplicates, and the shortcuts still do what they did (no global key interception).
- **Motion on three timings, transform and opacity only.** Layout never shifts, the terminal never refits on hover, reduced motion is one attribute away.
- **Remote files through an exact target label.** A bare host name resolved by the SSH config could reach a different machine than the terminal did; the label carries user, port, jump and identity explicitly and refuses what it cannot reproduce.
- **Kubernetes read-only as an allowlist before the runners.** A denylist misses new subcommands; the allowlist names what a read is.
- **Crash reporting off unless chosen.** Privacy default; the HUSK choice is honoured so an upgrade does not change it.
- **Grants pinned by the import graph.** A window's capability is computed from what its code reaches, so a refactor that widens or narrows reach shows up as a test failure, not as a silent privilege change (`787fac0` is the example).
- **HUSK identifiers kept under the Glyph name.** Upgrades, the keychain, `~/.husk` and the updater keep working; the rename is only visible.
- **Previews never persist before Apply.** The Appearance Studio previews on the live window through the real appliers and restores on Cancel (the review relied on it).

## 12. Migration, compatibility and release concerns

- **The hold.** Release authorization is explicitly suspended (operator, 2027-01-01, reaffirmed 2027-01-02). Do not: merge into `main`, rename the repository, create or push tags, trigger release workflows (including validate-only dispatches), create draft or public releases, publish installers, deploy, or change versions for release purposes. The version already reads 1.0.0 in `package.json`, `src-tauri/Cargo.toml`, `Cargo.lock` and `tauri.conf.json` from the prepared release; leave it.
- **When the operator re-authorizes:** follow the order in [GLYPH_REPOSITORY_MIGRATION.md](GLYPH_REPOSITORY_MIGRATION.md): preflight, rename, fast-forward `main` to the head of `design/transformation` (linear history, no merge commit), tag `v1.0.0`, verify the draft's signature against the shipped public key, set the notes, publish, check both manifest addresses (glyph first, husk kept). The parent checkout's `main` must not be pulled until its uncommitted Home work is set aside.
- **Compatibility:** identifiers, storage paths, keychain services, the updater key and shell integration are unchanged from HUSK 0.8; an installed HUSK updates in place on macOS and Windows (NSIS installs beside it), not through `.deb`/`.rpm`. Configuration keys are additive (`interfaceIcons`, the sidebar labels and Session Outline view keys in localStorage); retired keys (`husk.workingSet.height`) are removed on load.
- **CI:** the branch has passed the validation workflow on all three platforms at `5d4b1f5` (2027-01-01, before the hold); Vitest counts differ by platform because of platform skips. Nothing has been dispatched since.
- **Not verified for release:** a live in-app update from an installed HUSK 0.8; the Windows and Linux installers by hand; that the signing secret matches the shipped public key; Gemini CLI, Kimi Code, live API providers, LM Studio and Ollama; real GitHub pull request operations.

## 13. Future direction (owner-approved, documented only): Floating Islands

The owner has selected the next visual direction, **"Floating Islands"**. It is recorded here so that no one duplicates or pre-empts it. **It is not implemented, not prototyped and not started in this repository.** Codex will implement it in a separate phase from the owner's detailed design brief and visual reference, which the owner will supply.

What the direction includes, in the owner's words:
- a detached, vertically centred floating navigation dock;
- circular active navigation treatments;
- an inset floating tab strip;
- softly elevated workspace surfaces;
- refined depth and subtle lighting;
- the existing semantic colours and theme compatibility.

What already exists to build on, so the phase extends rather than replaces: the floating rail card and its geometry (`src/sidebar/`), the selection indicator and label mode, the tab strip and its indicator (`src/shell/TabBar*`), the shell gap and seam system (`Precision.css`, `App.css`), the capsule material (`--shell-capsule`, `--glyph-capsule*`), the four appearances' materials and the motion tokens (`glyph.css`, `motion.css`), and the contract tests that will need deliberate updates (§4.1). Constraints that stay: tokens only, hues on glyphs only, status with a shape or word, no layout-shifting motion, Light opaque, the terminal's fidelity over chrome, reduced motion instant, forced colours honoured, no new persistence without a reason.

Do not start it before the brief arrives, and do not start a separate build for it on the operator's machine without checking memory first (§6).

## 14. How Codex resumes safely

1. Open `$HOME/husk/design-lab.local` directly. Confirm the previous writer has stopped: this session stopped after the push that carries this handoff; it left no process (§15). If another agent or the operator is editing, stay read-only.
2. Run, from that root: `git rev-parse --show-toplevel`, `git status --short --branch`, `git worktree list`, `git log -6 --oneline`, `git diff --stat`, `git diff --cached --stat`, and `git ls-remote origin design/transformation` to confirm the local head matches the remote. Expect a clean tree, two worktrees (the parent on `main`, this one on `design/transformation`) and the same hash locally and remotely.
3. Read [AGENTS.md](../../AGENTS.md), then this file's §0, §2, §12 and §14, then [DEV_PROFILE.md](DEV_PROFILE.md) and [WORKFLOW.md](WORKFLOW.md) before running anything native.
4. Re-establish the baseline yourself: `pnpm install` if `node_modules` is missing, then `tsc`, the full Vitest run and `cargo test --lib` (§6). Compare with §9.1.
5. Build the sandbox and look at the four appearances before changing styles; keep the driver's limits in mind (§6) and report what could not be exercised.
6. Work in small, focused commits on `design/transformation`, targeted tests per change, the full regression before a push, the privacy scan before every push. Push only this branch.
7. Never touch the parent checkout, the installed app, the real `~/.husk`, the keychain, real Git or SSH configuration, or real infrastructure; use the sandbox and fixtures for every native check.
8. Update this handoff at each milestone as AGENTS.md §3 asks: state, evidence, next action, processes, approvals; cite implementation commits, not the handoff's own.
9. Do not begin Floating Islands until the owner's brief is in hand; do not resume release preparation until publication is explicitly re-authorized.

## 15. Processes and workspace state at handoff

- No process of this session is left: the sandbox app was quit with ⌘Q through the driver, the local AI fixture was stopped, the fake Docker CLI was removed from the sandbox HOME, the specialist worktrees were removed. The sandbox profile (`/private/tmp/glyph-dev-sandbox`) remains for reuse; it is synthetic. Its appearance is Pitch Black with a built-in wallpaper (the wallpaper selection changed during the review; the image it started with could not be identified afterwards).
- The operator's own `tauri dev` session from this worktree was no longer running at the end of the session; it was never driven. The operator's Android emulator (`GlyphReview`) and editors were left alone.
- The tree is clean after the handoff commit; `design-lab.local` is the only working worktree.

## Archive

The previous live handoff, with the infrastructure safety and readiness record, the pre-release visual refinement, the final-release block, the Phase 12 corrections, the authorizations, the approved decisions, the outstanding native interaction checks, the pending decisions and the parallel-development record, is in [HANDOFF_ARCHIVE_2026-12.md](HANDOFF_ARCHIVE_2026-12.md).
