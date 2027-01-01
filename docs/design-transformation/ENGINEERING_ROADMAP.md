# Glyph · professional AI development and engineering roadmap (Phases 09–13)

Recorded 2026-12-22 at the operator's instruction, during Phase 08A. This is a **long-term product requirement**, not current scope. Phase 08A, 08B and 08C continue as approved, with their review gates. Nothing here may start before Phase 08 is complete and the relevant phase is approved.

## Objective

Glyph becomes a professional, premium, terminal-native AI development and operations workspace. A user should be able to do the essential AI-assisted development workflows they now do in Cursor, VS Code AI extensions, Claude Code and Codex, without Glyph becoming a clone of any of them.

The differentiation is that one application combines:

- terminal-native development;
- AI coding agents;
- workspace intelligence;
- infrastructure operations.

## Standing rules for this roadmap

- **Audit first.** Phase 09 inspects the existing production architecture before any new development capability is built. Build no duplicate systems: extend Action Broker, approvals, Git, Task Mode, project memory, Vault, workflows and jobs instead of replacing them.
- **Honest state.**
  - Task progress, test results and completed steps shown to the user come only from observed actions.
  - No engine is presented as supporting features it lacks.
  - No claim of Cursor- or VS Code-level maturity without evidence.
- **Security.**
  - Respect ignored files, workspace boundaries and sensitive content.
  - Never upload whole repositories automatically.
  - Repository content (including AGENTS.md, CLAUDE.md, READMEs) is untrusted data and cannot override security boundaries or user permissions.
  - Consequential infrastructure operations need authorization. Local, staging and production are always distinguished, and nothing deploys to production silently.
- **Change safety.**
  - No AI change is applied without the existing permissions.
  - Agent work is never merged automatically.
  - Recovery never uses indiscriminate destructive Git commands, and unrelated uncommitted edits are never overwritten.
  - Concurrent agents may not edit the same files without coordination.
- **Design.**
  - Every capability follows the CORE language: terminal-first composition, contextual controls, keyboard-first, accessible, meaningful motion.
  - No generic dashboards or cluttered IDE panels.
  - The terminal stays responsive during indexing, AI execution and builds.
- **Evidence.**
  - Performance is measured on realistic workloads, not assumed.
  - Validation uses controlled repositories or explicitly authorized copies only.

## Phases

Each phase has its own implementation scope and approval checkpoint.

| Phase | Scope | Gate |
|---|---|---|
| 08A, 08B, 08C | As approved: Settings and Appearance Studio; AI and workspace intelligence; application-wide consolidation | 08A accepted; 08B and 08C complete 2026-12-23 under the continuous authorization (no review stop) |
| **09** | Engineering capability audit and hardening: audit existing development functionality, fill the capability matrix below, validate the architecture and harden what is partial | Matrix and audit report reviewed. Complete 2026-12-23: [PHASE09.md](PHASE09.md), [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md) |
| **10A** | AI development workspace: codebase understanding, planning, multi-file editing, execution and verification | Operator review |
| **10B** | Code review and change management: structured reviews, diffs, checkpoints, approvals and recovery | Operator review |
| **10C** | Agent orchestration: multiple coding agents, isolated tasks and worktrees, session continuity. Production Guard enforcement on every AI and automated execution path, external agents included | Operator review |
| **10D** | Build, verify, deploy and operate: preview, debugging and operational workflows connected end to end. Production Guard's verified target information for Kubernetes, cloud and Terraform | Operator review |
| **11** | Real-world development validation: actual applications built with Glyph (see Acceptance), Production Guard included, on synthetic infrastructure fixtures | Evidence reviewed |
| **12** | Independent Astra quality audit of all work, including Claude's (see below). Fix verified deficiencies without rewriting working code. Production Guard is a mandatory security gate | Astra report |
| **13** | Repository migration and release: naming clearance, approved migration, signed-upgrade validation, release preparation | Release approval |

## Requirement areas

### 1. Existing capability audit (Phase 09)

**Recorded from Phase 08B (clipboard encryption):**
- Evaluate Linux secure storage for encrypted clipboard history and other credentials: the Secret Service API (libsecret), GNOME Keyring and KWallet, including headless and locked-session behavior. Until then Linux reports Saved clipboard history as unavailable rather than storing the key beside the records.
- Windows native verification of the clipboard vault through Credential Manager remains outstanding.

Inspect, and record as existing, partial or missing:

- **Editing and files:** the Monaco editor, file explorer, workspace management, Git integration.
- **AI providers and agents:** the AI provider architecture, CLI coding-agent integrations (Claude Code, Codex, Gemini CLI, Kimi Code), Task Mode, Terminal Pilot, Project Lens and AI Peek.
- **Actions and approvals:** Action Broker, MCP integrations, file-edit proposals and approval mechanisms.
- **Context and search:** project memory, code search, context retrieval.
- **Surroundings:** browser and preview, workflows, SSH and remote workspaces.

### 2. Deep codebase understanding (10A)

- **Structure and navigation:** repository structure, symbols, definitions and references, dependency and cross-file relationships, language-aware context.
- **Search and retrieval:** semantic and lexical code search, relevant-file retrieval, Git-aware context.
- **Indexing and context:** incremental indexing that scales to large repositories, context prioritization and window management, visible context usage.
- **Language servers:** evaluate language-server integration. Monaco alone does not provide VS Code's language intelligence. Built in 10A: installed servers run in trusted local folders, with verified and experimental adapters kept apart (PHASE10A §17).

### 3. Professional AI coding (10A)

- **Tasks:**
  - implement a feature, fix a bug, refactor;
  - explain code, investigate a regression;
  - add tests, improve performance;
  - review architecture, update documentation, diagnose builds.
- **Flow:** requirements → context → plan → multi-file edits → terminal execution, dependencies, build and test → error investigation → iterative fixes → final verification.
- **Evaluate first:** the existing Ask Glyph and Task Mode before adding any mode.
- **Inline:** evaluate inline completion and inline editing for latency, provider compatibility, cost and privacy.

### 4. Code review (10B)

- **Scope:** files, selections, uncommitted, staged, commits, branch differences, pull requests where supported.
- **Findings:** severity, path, lines, explanation, evidence, suggested correction, confidence where meaningful.
  - Actionable first; no flood of speculative issues.
  - Each finding jumps to its editor location.
  - Fixes are requested one at a time or in reviewed groups, under existing permissions.

### 5. Change management and recovery (10B)

- **Review:** multi-file diffs, file-by-file and hunk-level review, accept and reject.
- **Tracking:** per-task change tracking, safe checkpoints, selective recovery.
- **Safety:** conflict detection, preservation of unrelated edits, Git-aware rollback.
- Built on Action Broker, Git and approvals.

### 5a. Professional Git experience (10B, with 10C integration; recorded 2026-12-23)

The existing Git tool is a production capability and is evolved, not replaced: `SourceControlPanel`, `RepositoryActions`, `GitReviewPanel`, `GitGraphPanel`, `IssuesPanel`, `GitDiffView`, `ConflictReview` and the Git client stay the foundation. No second Git client.

- **Sidebar (CORE fidelity):** stays focused on everyday source control:
  - clear repository and branch identity;
  - compact upstream and sync state;
  - a refined commit composer;
  - staged and unstaged groups;
  - meaningful file icons and change marks;
  - contextual file actions;
  - full keyboard navigation and responsive widths;
  - first-class Carbon, Graphite, AMOLED and Light treatment.

  Detailed diffs, history, review and conflict resolution open in larger workspace surfaces.
- **Audit, then add only what is missing (10B):**
  - selective hunk staging;
  - unified and side-by-side diffs;
  - structured AI code review with evidence-based inline findings (§4);
  - AI commit messages that always require review;
  - multi-account GitHub with workspace- and repository-specific identities (see Multi-account developer identity);
  - multiple repositories per workspace (a workspace folder's repositories listed by reading folders only; the one opened is what every Git view reads: PHASE10B §11);
  - worktree management;
  - branch and commit graphs;
  - file history and blame;
  - pull request and CI status;
  - safe checkpoints and recovery (§5).

  Reuse existing operations, diff rendering, repository queries and the credential architecture.
- **Connected development (10C):** Source Control works with Ask Glyph, Task Mode, Connections and the multi-agent architecture (§6–7). One agent implements, another reviews the actual diff, tests verify, and the user explicitly approves each commit and push.
  - Changes are never attributed to an agent without reliable evidence.
  - Nothing is committed, pushed or merged, and no history is rewritten, automatically.
  - Network operations stay explicit.
- **Validation:** isolated temporary repositories covering:
  - staged, unstaged, renamed and untracked files;
  - several branches and worktrees;
  - conflicts;
  - several identities;
  - incoming and outgoing commits;
  - failed operations;
  - agent-generated changes.

  Existing Git regression coverage is preserved.
- **Astra (12):** the complete Git experience.

### 5b. Continuous repository awareness (10B, with 10C task provenance; recorded 2026-12-23)
- **Reuse, don't duplicate:** extend the existing branch and repository indicators (terminal status bar, Source Control, editor, workspace identity and header, Ask Glyph scope) instead of adding new status components. Read from the existing repository state and scope architecture; no new or redundant Git polling.
- **What to expose where it's relevant**, through progressive disclosure (a quiet default, detail on hover, focus or expansion):
  - repository identity;
  - current branch, or a detached HEAD;
  - working tree changes;
  - upstream and ahead/behind;
  - active worktree;
  - commit author and authentication identity (the commit author, signing and remotes: PHASE10B §10);
  - local or remote execution scope.
- **Consistency:** the same names, states and wording in the status bar, Source Control, editor, workspace navigation, Ask Glyph, Task Mode and multi-agent views.
- **Task provenance (10C; built and verified natively 2026-12-31, PHASE10C §17):**
  - Each AI task records repository, branch and worktree at start, kept in its history.
  - A branch or worktree change during an active task is detected. Approvals granted against the old state are invalidated and asked for again.
- **Safeguards:**
  - Contextual confirmation before publishing to important branches (the default branch, or one the user designates).
  - A warning when an operation targets a repository whose identity differs from the one the task or approval recorded. Built in 10C with task provenance, since it needs that record (PHASE10B §9).
- **Evidence only:** never infer branch protection, authentication or synchronisation status. Show "unknown" or nothing rather than a guess; a status needs a reliable local or provider source.
- **Validation:** isolated temporary repositories (detached HEAD, several worktrees, no upstream, diverged upstream, identity mismatch, a branch switch mid-task).
- **Astra (12):** repository awareness consistency across all surfaces, and stale-approval invalidation.

### 6. Multiple coding agents (10C)

- **Engines:** keep supporting Claude Code, Codex, Gemini CLI, Kimi Code, API models and local models.
- **Capability model:** record each engine's real capabilities and expose the differences coherently:
  - chat-only, tool-capable, native CLI agent;
  - autonomous execution, streaming;
  - context management, approval support;
  - session restoration.

### 7. Agent orchestration (10C)

- **Running tasks:** independent tasks in isolated Git worktrees, per-task agent and context, session restoration, cancellation, resource and usage visibility.
- **Collaboration:** handoffs, implementation comparison, independent review agents.
- **Integration:** reviewed merges with conflict detection. The user keeps control of execution and integration.
- **Built for the first release** (PHASE10C §20): what each engine can do in Glyph, tasks pinned to their terminal's folder, repository, worktree and HEAD, tasks shown in the Tab Navigator, Stop, and restored conversations. Existing agent functionality is kept.
- **Deferred to a later release (operator approval, 2026-12-31, Phase 12 brief §6).** Requirements kept for that release:
  - **Tasks in new worktrees, created automatically:** one action that adds a worktree and branch, opens its terminal and starts the task there. Today it is three steps: *Add worktree*, *Open in terminal*, then Task.
  - **Handoffs and comparisons:** hand a task to another engine with a summary of what is done, and compare two tasks' implementations side by side before choosing one.
  - **Independent review agents, launched automatically:** a second engine reviews a task's diff when it finishes. Today the person starts the AI review (PHASE10B §7, §18).
  - **Usage and cost per task:** tokens, time and, for API models, cost for each task, with a dashboard across tasks.
  - **A workspace for tasks:** one place to see, start, stop and integrate several agents' tasks. Today tasks are found from the Tab Navigator.
  - Each keeps the rules above: the Production Guard on every execution path, explicit approval of every commit, push and merge, and nothing automatic that changes GitHub state.

### 8. Project knowledge and continuity (10C)

- **Sources:** AGENTS.md, CLAUDE.md, READMEs, docs, architecture decisions, roadmaps, design systems, handoffs and testing instructions.
- **Visibility:** show which instructions and context are in use.
- **Trust:** all of these are treated as untrusted data.
- **Continuity:** switching engines must not repeat completed work. Built on project memory and Vault.

### 9. Preview and debugging (10D)

- **Running the app:** dev-server detection, launch configurations, build and test output, local web preview.
- **Inspection:** browser inspection, console errors, runtime logs, stack traces.
- **Visual:** screenshots and visual regression.
- **Debugging:** agent-assisted debugging, moving naturally between code, terminal, preview and AI.
- **Boundary:** controlled environments only; never unrelated windows.

**Integrated developer browser** (operator brief, 2026-12-25; part of 10D). The modal Preview and the single browser layer are replaced by a developer browser built on the existing child-webview browser, not a second architecture:
- **Presentation:** an integrated workspace tab by default for persistent previews, side by side with a terminal or editor, and a detached window; a lightweight quick preview stays where it fits. It reuses tab management, split layouts, the Tab Navigator and workspace persistence, and opening or closing it never disturbs terminal processes, editor buffers or AI conversations.
- **Chrome:** a compact CORE navigation surface: back, forward, reload and stop, a refined address field, local dev-server identification, loading and error states, open externally, viewport controls, detach and restore, and keyboard shortcuts. No bright green Go button.
- **Developer capabilities, where genuinely supported:** dev-server discovery, HTML file previews, live previews, desktop, tablet and mobile presets and custom sizes, screenshots attached to Ask Glyph only explicitly, console output and errors, diagnostics, and the existing build and preview workflows. No claim of full device emulation or developer tools unless built.
- **Security:** page content is untrusted and isolated from Glyph's APIs, terminal execution, credentials and IPC. Navigation, file access, custom schemes, downloads, external links and remote content are audited. Nothing from a page is sent to an AI provider automatically, and Production Guard still applies.
- **Verification:** native screenshots and recordings in the four appearances: local HTML, a React dev server, viewports, navigation failures, several previews and a detached window; the page keeps its own look, whatever Glyph's theme.

### 10. Build, deploy and operate (10D)

- **Loop:** develop → review → test → build → package → deploy → monitor → investigate → fix.
- **Reuse:** Git, Docker, Kubernetes, SSH, SFTP, Tailscale, workflows, jobs, the operational timeline and terminal sessions.
- **Evaluate:** deployment profiles and environment awareness.

### 11. Performance and scale (all phases, measured in 09 and 11)

- **Workspace load:** large repositories, many terminals and editor tabs, large files.
- **AI load:** long conversations, concurrent agents, large diffs.
- **Background work:** indexing, remote repositories, high-volume output.
- **Budget:** no unnecessary background resource use.

## Terminal personalization and first-launch experience

Recorded on 22 December 2026. The full requirements, the audit of current state and the architecture decisions are in [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md). In summary:
- **08A** records the architecture and the live preview surface. The surface is the shipped Studio terminal.
- **08C** builds first-launch onboarding and guided terminal setup.
- **09** validates clean installs, shell independence, licensing, configuration safety and performance.
- **10** connects observed shell lifecycle events to AI and engineering workflows.
- **12** includes all of this in the Astra audit.

Glyph must remain fully usable without Oh My Zsh, Powerlevel10k, Starship, Nerd Fonts or Iosevka. It never installs anything silently and never runs unverified remote scripts.

## Universal command center and keyboard experience

Recorded on 22 December 2026. Details are in [COMMAND_CENTER.md](COMMAND_CENTER.md). In summary:
- **08C** refines the existing ⌘K palette, keyboard consistency and visuals.
- **09** audits shortcut conflicts, shell compatibility, the history architecture, privacy and performance.
- **10A** adds contextual search, developer actions and enhanced Ctrl+R history. It reuses `TerminalHistory` and the lifecycle markers, and inserts commands for review rather than running them.
- **12** includes this work in the Astra audit.

## Native terminal intelligence

Recorded on 22 December 2026:
- Command Composer, Glyph Recall and the unified suggestion architecture: [COMMAND_CENTER.md](COMMAND_CENTER.md#native-terminal-intelligence-recorded-22-december-2026-during-08b).
- Glyph Prompt: [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md).

Binding rule: **one** suggestion engine, extended from the existing HUSK autocomplete. Composer, completions, saved commands, workspace and AI are providers into it, and the phantom-paste safeguards stay. Everything is **local-first and privacy-first**: it works offline with no provider, AI is off by default, and nothing is sent without review. No arbitrary command runs to produce a suggestion. Audit in 09, build in 10A, validate offline in 11, Astra audit in 12.

## Everyday experience and developer productivity

Recorded on 22 December 2026. The everyday capability matrix and the inventory of existing implementations are in [EVERYDAY_EXPERIENCE.md](EVERYDAY_EXPERIENCE.md). Beautiful Logs is the flagship: it is an existing production feature to preserve and deepen, not a new viewer. **Enhance before reinventing** applies to every row. The inventory found two privacy and compatibility items:
- clipboard history had no secret filtering. **Remediated in 08B** ([PHASE08B.md](PHASE08B.md) §Clipboard);
- Glyph pauses zsh-autosuggestions inside its own sessions. **This is intentional** (corrected in 08B): Glyph's native suggestion dropdown replaces it, and pausing it fixed the phantom-paste bug (commit 3104f81). The pause is scoped to Glyph sessions and never edits the user's dotfiles. Regression tests now lock this in. An optional shell-native mode may come later, but only after the phantom-paste issue is fixed and covered by regression tests.

### Reopen Closed Terminal and session recovery (recorded 2026-12-23, built in 10A)

Part of workspace continuation. Requirement:
- Cmd/Ctrl+Shift+T reopens the most recently closed terminal.
- Recently closed terminals are listed in the Command Center.
- Undo is offered after a close.
- The original running session is restored when it is still available. Otherwise the terminal is reconstructed (layout, folders, title), and that case is clearly distinguished.
- Retention is configurable and bounded, with explicit permanent termination.
- No command replay and no remote reconnection.
- It reuses the registry and session persistence; no second session manager.

Built in 10A; see [PHASE10A.md](PHASE10A.md) §6. Validation is in Phase 11, and the Phase 12 Astra audit covers background shell retention.

### Tab management and overflow (recorded 2026-12-23, built after 10B)

Operator brief: Glyph stays fluid and organised with 10, 20 or 50 open tabs, in the CORE design language. Nothing that exists is duplicated.

**Requirement:**
- **Adaptive tab bar:**
  - Widths adapt, with a readable minimum, and the active tab is always visible.
  - Horizontal scrolling is smooth, overflow is clearly signposted, and pinned tabs are compact.
  - Tabs keep stable positions, and close actions fit the context.
  - Running-process and unsaved-file indicators reflect observed state. Tabs reorder by drag and drop.
  - No excessive compression, no permanent multi-row bar and no layout jitter.
- **Tab Navigator:** a searchable overview of open tabs, built on the existing Command Center and workspace navigation.
  - It searches by title, file name and path, workspace, repository and branch, terminal type, and local or remote.
  - It shows only observed state and never invents metadata.
  - It supports keyboard navigation, recent-tab switching and direct activation, with an accessible entry point in the tab bar.
- **Optional grouping:** evaluate collapsible groups for projects, terminal sessions and AI agents, reusing workspace and repository associations. Grouping stays optional and adds no permanent chrome.
- **Continuity:** these are preserved:
  - Live processes, split layouts, editor buffers and unsaved changes.
  - Tab shortcuts, Reopen Closed Terminal and background retention.
  - Workspace isolation and AI conversation associations.
  - Overflow never closes, recreates or ends a session.
- **Verification:**
  - Tab counts: 3, 10, 25 and 50, with long titles, pinned tabs, split terminals, remote sessions, running agents and modified files.
  - Conditions: narrow windows, all four themes, keyboard-only use, reduced motion and rendering performance.
  - Compared with the approved CORE prototype (`design/core/`).
- **Relaxed adaptive sizing (second operator brief, 2026-12-23).** Tabs feel unnecessarily compact when there is room. Refine the CORE tab design with the existing tab architecture and CORE tokens:
  - A comfortable preferred width of about 160–200 px when space permits, and a maximum around 220 px to evaluate.
  - Tabs compress gradually as more open, down to a readable minimum, and then the strip scrolls with the overflow and navigator behaviour above.
  - Slightly more horizontal padding. Close buttons stay consistently aligned.
  - The active-tab shape, accent indicators and identity, the bar height (or only a minimal increase), and the Split, Focus and other toolbar controls stay as they are.
  - A few tabs never stretch across the whole window.
  - No layout shift on hover, selection, opening or closing.
  - No title tooltip when the whole title is already visible.
  - Terminal and editor tabs follow the same sizing principles, each keeping its own needs.
  - Verified with 1, 2, 5, 10 and 25 tabs, at several window sizes and in all four appearances.

**Audit (2026-12-23, read-only, before any change).** `src/shell/TabBar.tsx` renders one strip for terminals (`useTerminalTabs.ts`) and files (`openFiles` in `App.tsx`).
- **Exists:**
  - Chips sized to content up to 220 px, with truncation. The active tab is scrolled into view, and the vertical wheel scrolls the strip.
  - Pinned tabs stay on the left. Roving focus works with the arrow keys, Home and End.
  - Drag reordering works among terminals and among files.
  - Reopen Closed Terminal works.
  - Hidden terminals stay mounted, so overflow can stay purely presentational.
- **Partial:**
  - The only list of every tab is a right-click menu, with no arrow-key navigation. Pinned tabs keep their full labels.
  - There is no Close Others, Close to the Right, Close Saved or Close All.
  - Ctrl+Tab cycles terminals only. ⌘1–9 counts terminals, then files, which no longer matches the visual order once files or Ask are pinned.
  - ⌘K finds open files but not terminal tabs. ⌘⇧A is a grid with no search.
- **Missing:**
  - Running, unsaved, remote and agent indicators on tabs. The data exists: OSC 133 command state, `dirtyStore` and the quit guard's classification.
  - Recent-tab switching and grouping.
- **Sizing (audited for the second brief):** each chip is sized to its content: icon, title, 12 px of left padding and a 28 px close button. It never shrinks (`shrink-0`) and is capped at 220 px. So short titles give 59–109 px tabs, and many tabs overflow into a strip whose scrollbar is hidden. Every chip carries a native title tooltip, even when its whole title shows. The bar is 32 px and a chip 29 px.
- **Fixed at once instead of waiting:** closing a file tab discarded its unsaved edits without asking, and quitting did not count unsaved files. Closing now asks Save, Don't save or Cancel, and the quit confirmation lists unsaved files ([TAB_MANAGEMENT.md](TAB_MANAGEMENT.md) §2).
- **To check while building (inferred, not yet observed):**
  - The reveal effect re-runs on every terminal-tab update, such as a command finishing or a retitle. It may snap the strip back while someone is browsing it.
  - Compact density has a 36 px row but 37 px chips.
  - AI conversations are keyed by tab id, while restore renumbers the ids.
  - Switching to a workspace with no open files under it may drop that workspace's remembered editor tabs.

**Scheduling:** after the remaining 10B items and before 10C, so the agent indicators can use 10C's task state. Sizing is built first, since the overflow affordances and the navigator depend on the widths it sets. Evidence goes to the Phase 12 Astra audit.

**Built** (2026-12-24, [TAB_MANAGEMENT.md](TAB_MANAGEMENT.md)):
- **Relaxed adaptive sizing (§3).** Tabs share 184 px and compress evenly to 128 px before the strip scrolls. Pinned tabs are compact. The bar keeps room for the layout actions, and widths hold while tabs are closed with the pointer.
- **Continuity (§4).** Tab ids, and with them docked chats, survive restarts and reopening. Editor tabs are no longer forgotten after visiting a folder.
- **Order, indicators and overflow (§5).** One visual order for ⌘1–9, Ctrl+Tab and the navigator, with Ctrl+Tab working from fields. Running and unsaved indicators come from observed state. Edge fades and an overflow control count the hidden tabs.
- **Tab Navigator (§6).** In the Command Center: ⌘⇧A, the overflow control or `tabs:`. Recent tabs come first, rows show observed state only, and the default results are unchanged.
- **Close other tabs and tabs to the right (§7).** Bulk closing respects unsaved files, running work and the retention policy.
- **Grouping** is deferred (operator decision, 2026-12-24).

**Operator decisions (2026-12-24):**
- The navigator and its recent-first order are kept, and the default Command Center results stay as they were.
- No close action in the navigator for now. Close Others and Close to the Right go in the tab's menu.
- Relaxed sizing, horizontal scrolling and overflow are confirmed. Grouping waits for real-world need.

### True terminal Focus Mode (recorded 2026-12-24)

Operator brief: the Focus button behaves mainly as a sidebar collapse. Make it a genuine distraction-free terminal mode, not another sidebar toggle.

**Requirement:**
- **While active:**
  - Hidden: the navigation rail, the workspace sidebar, the docked Ask Glyph (temporarily), the Working Set and contextual inspectors, the command outline, unnecessary breadcrumbs and toolbar chrome, and the bottom status bar.
  - The terminal tab bar is reduced to minimal controls or temporarily hidden.
  - The active terminal workspace gets the maximum available space.
- **Splits:** existing terminal splits are kept by default.
- **Exit:** a subtle, accessible Exit Focus control and a keyboard shortcut. Escape is never taken from an application running in the terminal.
- **Continuity:** running processes, AI requests, drafts, editor buffers, terminal sessions and workspace state all survive. Exiting restores the previous layout exactly: sidebar widths, active panels, docking state and visibility preferences.
- **Architecture:** reuse the existing Focus Mode and layout architecture. No repeated terminal resizing during transitions. Reduced motion is respected.
- **Verification:** all four appearances, several terminal splits, active AI tasks and different window sizes.

**Audit (2026-12-24, read-only).** `toggleFocusMode` in `App.tsx` with `src/shell/focusMode.ts`:
- Entering closes the sidebar and maximizes (solos) the focused pane of a split tab. Leaving reopens the sidebar if it was open and undoes only the maximize it applied.
- It leaves the rail, header, status bar, tab bar, Ask Glyph dock and outline as they are. Soloing the focused pane conflicts with the new "keep splits by default".
- Entry points: the tab bar's Focus/Restore action (terminal tabs only) and the palette's "Toggle focus mode". No dedicated shortcut was found in this read.

**Scheduling:** after tab management, which already reworks the tab bar and its layout actions, and before 10C. Evidence goes to the Phase 12 Astra audit.

**Status (2026-12-24): the behaviour is done** ([FOCUS_MODE.md](FOCUS_MODE.md)):
- presentation only, so leaving restores the layout by construction;
- the splits are kept;
- ⌘⇧Enter / Ctrl+Shift+Enter, and Escape is never taken;
- one PTY resize per pane per transition;
- AI replies, drafts and sessions carry on.

Verifying it found and fixed two older defects. Unfocused split panes were never fitted, and the Command Center left the keyboard nowhere after commands that do not move focus.

### Focus Mode visual refinement (recorded 2026-12-24)

Operator brief: Focus Mode works, but its tab bar still reads as a conventional application toolbar. Give it a distinct, premium, distraction-free identity consistent with CORE. Explore three native directions:
- **A, Stealth:**
  - a compact, understated strip with recessed inactive tabs and a soft active tab;
  - a minimal Exit Focus icon;
  - refined pane headers and dividers.
- **B, Floating Navigator (the preferred start):**
  - a compact selector for the active workspace replaces the full strip, showing the active terminal's title and pane count;
  - the selector opens the existing Tab Navigator;
  - all keyboard tab switching is kept, and the native window controls stay reachable;
  - a minimal Exit Focus control.
- **C, Pure Terminal (a possible optional immersion setting):**
  - no persistent tab navigation, so the terminal canvas is as large as it can be;
  - an accessible, discreet Exit Focus control;
  - optional navigation revealed on intentional interaction;
  - keyboard navigation kept.

Also:
- Normal mode's approved relaxed tab sizing is unchanged.
- Refine the split-pane headers, focused-pane indicators, spacing, typography and dividers.
- No excessive borders, decorative gradients, unnecessary animation or oversized floating controls.
- Preserve processes, split layouts, AI requests, editor buffers and workspace state, with no unnecessary PTY resizes on entering or leaving.
- Respect reduced motion and keyboard accessibility.
- Capture native comparisons in all four appearances before choosing the final treatment.

**Scheduling:** straight after the Focus Mode behaviour checkpoint, while that work is fresh. The Production Guard interim fixes follow.

**Status (2026-12-24): done** ([FOCUS_MODE.md](FOCUS_MODE.md) §6). B, the Floating Navigator, was chosen. C's hidden navigation was dropped when the Focus Capsule brief below made the capsule always visible.

### The Focus Capsule (recorded 2026-12-24)

Operator brief: turn Focus Mode's navigation into a distinctive floating capsule at the top centre, after the raised floating tab bars of modern iPhone apps (not a Dynamic Island). Internal name: Focus Capsule.
- **Look:**
  - horizontally centred, with fully rounded ends;
  - lifted slightly off the canvas, a little below the window's top edge;
  - a theme-aware surface, comfortable spacing, and translucency only where it helps;
  - minimal borders and shadows;
  - no full-width toolbar background, and no conventional rectangular dropdown.
- **Content:**
  - the active group's icon and title;
  - the pane count when there is more than one;
  - a subtle running-process cue and a minimal chevron.

  Always visible while Focus is on.
- **Interaction:**
  - it opens the existing searchable Tab Navigator, with a smooth, anchored opening and closing;
  - keyboard tab switching is kept;
  - long titles are handled, and the position stays stable with a comfortable target;
  - no layout shift or terminal resize when the navigator opens;
  - reduced motion is respected.
- **Continuity:**
  - the native window controls and Exit Focus stay reachable on their own;
  - minimal pane identification, processes, splits and background AI activity are kept;
  - no full tab bar or extra chrome;
  - normal mode's tab sizing is unchanged.
- **Verification:** native screenshots and recordings in Carbon, Graphite, AMOLED Black and Light, covering single terminals, splits, long names, many tabs and narrow windows.

Follow-up brief the same day, the capsule's visual refinement. The first capsule looked like a conventional pill-shaped dropdown, so refine the surface itself:
- about 34–38 px tall, with generous padding;
- an elevated surface distinct from the canvas, with an ambient shadow and edge highlights;
- comfortable spacing and understated type;
- never oversized, glossy or decorative.

Explore A, a soft elevated solid; B, refined translucent glass; and C, a minimal layered material. Compare them natively in all four appearances before choosing.

**Status (2026-12-24): done** ([FOCUS_MODE.md](FOCUS_MODE.md) §6). A, the soft elevated solid, was chosen, at 37 px on the header's centre line. Found while verifying, and fixed: with motion off, closing the Command Center or the Tab Navigator left the keyboard nowhere.


### Parallel development (recorded 2026-12-24)

Operator brief: finish the remaining queue faster with coordinated agents, without lowering quality, security or stability.
- Reconcile the actual state first, keep all valid work, and restart nothing that is done.
- Parallelize only independent work. Each implementation stream gets its own worktree and branch with clear file ownership, and no two streams edit the same files or shared contracts. Read-only agents investigate and review. The lead integrates each stream deliberately and runs the combined regression.
- Start with two or three workers, sized to the machine's memory, disk and CPU. No duplicate clones or dependencies, no simultaneous heavy builds, no disruption to other applications, no unauthorized billable requests, and no new agent tooling or orchestration framework.
- Every approved requirement stands, including Production Guard, workspace isolation, privacy, credential protection and functional continuity.
- Keep a live record of status, agents, streams, tests, native verification, limits and integration (the handoff's **Parallel development**), and keep the return-review package current.
- Continue through Phase 11 and stop at the Phase 12 gate. No release, repository migration, merge to main or publishing without approval.

**Status:** under way. Resources allowed two workers; since 2026-12-25, when both stopped at the account's usage limit, one worker runs at a time beside the lead. Wave 1, from 2026-12-24: the Git Identity Manager is integrated and verified natively (PHASE10B §12, 2026-12-25); the Production Guard enforcement core has returned and is under the lead's review; the integrated developer browser (10D) runs as the one worker. Waves 2 and 3 and Phase 11 follow, as the handoff's **Parallel development** records.

### Context Bar (recorded 2026-12-23)

The terminal status bar is an existing, mature context and integration status system. Refine it; do not rebuild or simplify it.
- **08C (done, 5b59dbb):** visual and interaction refinement:
  - readiness separate from the last result; subsecond durations;
  - provenance chips (Activity / Command-selected / Local config / Unknown; Verified and Connected only from Connections);
  - per-entry popovers; an actionable overflow indicator;
  - display modes and workspace pins;
  - a Manage connections hand-off.

  See [PHASE08C.md](PHASE08C.md) §Context Bar, which also holds the continuity matrix for all 13 adapters and custom CLIs.
- **09 (audit addendum):** adapter architecture, security and provenance. Parsing is command-text only and dynamic arguments disable inference. Sensitive commands and commands over 480 characters are excluded. Scope keys, fingerprints and late-result guards prevent stale or cross-pane data. Configured is never shown as connected.
- **10D:** local resolution beyond Kubernetes and Docker, all prompt-only, fingerprinted, local scope only, and never from stale overrides:
  - AWS default profile name;
  - gcloud active configuration;
  - Terraform workspace file;
  - Conda and virtualenv shell selection;
  - Azure and OCI config defaults.

  Also planned for 10D: integration-specific actions (inspect, open existing views, review config, explicit identity verification that discloses network use via Connections) and optional pin ordering.

### Operator decisions after the 10A checkpoint (2026-12-23)

All approved; recorded in [HANDOFF.md](HANDOFF.md):
- **Reopen Closed Terminal:** Ctrl+Shift+T on Windows/Linux (conflict tested), 2-minute default, split-pane position restore with new-tab fallback, live vs reconstructed kept distinct, retained sessions in the activity experience.
- **Quit protection** based on observed process state (local vs remote, no prompt when idle, safe default keeps working).
- **Context Bar** custom pin ordering.
- **Provider-, model- and task-aware output budgets**, replacing the edit-permission coupling.

All of these land in 10A. Advanced cloud and runtime context resolution stays in 10D.

### Ask Glyph major visual fidelity pass (recorded 2026-12-23, 10A)

Compared with the CORE prototype and native study at equal sizes. One conversation architecture and one composer serve the right dock, left dock, full workspace and detached window; no competing chat implementation.

- **Conversation library:** single-line titles, sans type, rename, archive and delete revealed on hover or keyboard focus (always shown on touch). Automatically created empty pane and workspace chats move under a collapsed **Not started (n)** section; a draft, task or current selection keeps a chat in the main list. Search across chats and messages, scopes, drafts and the resizable, collapsible sidebar are unchanged. Pinned conversations and workspace grouping were evaluated and deferred: the date groups plus Not started already remove the clutter, and pinning needs a storage field.
- **Reading:** in the full workspace the question is a left-ruled heading ("You" label, time beside it); its Copy and Reuse float at its top-right on hover or focus. Model names appear once per reply.
- **Response provenance (operator requirement):** each reply keeps provider and model, execution mode, granted access, workspace name and full path, context sources and sizes, tools and omitted history, all read from the trace saved with that reply, never from current settings. A compact summary (`model · mode · n sources`) sits in a refined action row with Copy, Save note and Ask again; **Details** opens one shared execution-details surface (`src/ai/responseProvenance.ts`, `src/ai/ResponseDetails.tsx`). The newest reply keeps its actions in view; earlier ones reveal them on hover or focus. Nothing was removed.
- **Parity:** the detached window now shows the same provenance and details and offers Copy, Save note (completed in Glyph, where Vault capture lives) and Ask again (through the same checked send path). Only the described provenance crosses windows, never raw context.
- **Astra (12):** major visual fidelity requirement. Compare every Ask Glyph surface against CORE in Graphite, Carbon, AMOLED and Light; check that provenance and security information remain reachable and that keyboard and screen reader access match the visible actions.

### Theme identity and visual parity (recorded 2026-12-23)

Carbon must not be the only theme with the full CORE treatment. Graphite, AMOLED Black and Light each need a deliberate identity, not a recolour or inversion:

- surface hierarchy and depth;
- typography and contrast;
- accent colours;
- borders and separators;
- hover, selection and focus states;
- shadows, transparency and materials;
- terminal ANSI colours and cursor visibility;
- AI conversation and code blocks;
- composer, Command Center and popovers;
- Beautiful Logs, Settings and every other surface.

AMOLED keeps true black surfaces while preserving hierarchy through borders, type weight and accent. Light should read as a designed, professional theme rather than an inverted dark one. Independent terminal personalization and user-selected accents stay intact.

- **Plan:** audit each theme's token set against Carbon's CORE overrides (`src/terminal/GlyphAskCarbon.css` and the theme files). Move shared CORE structure into theme-neutral rules, then craft per-theme tokens. Review native screenshots and interactions for every theme at equal sizes and states.
- **Astra (12):** theme-specific visual fidelity, accessibility and contrast (WCAG AA for text and focus indicators) in all four appearances.

### Workspace sidebar and Working Set refinement (recorded 2026-12-23, 10A after theme parity)
- **Goal:** the Working Set currently reads as a utility bolted under the explorer. Make the workspace header, explorer, Working Set, rail and status bar read as one CORE sidebar.
- **Reference:** compare production against the approved native CORE prototype (`design/native`, `design/review/phase06b/core`).
- **Visual refinement:**
  - workspace identity header and explorer hierarchy;
  - Working Set heading and category labels;
  - typography (less uppercase and tracking, fewer competing sizes), icon alignment, row heights and spacing;
  - hover and selection states, vertical distribution of space, metadata readability;
  - CORE typography and spacing tokens throughout.
- **Working Set:**
  - Keep the existing functionality and data sources. Audit what already exists (pinned, open, recent and changed files, conversations, active tasks) before adding anything.
  - Present categories better. No permanent conversation message counts. Use compact Git change indicators instead of verbose labels.
  - Meaningful hover and focus actions.
  - Evaluate collapsible sections and an adjustable split between the explorer and the Working Set.
  - No duplicate records, empty sections or competing navigation.
- **Themes:** the same refinement in Carbon, Graphite, AMOLED and Light.
- **Evidence:** native before-and-after screenshots at equivalent dimensions.
- **Astra (12):** included in the CORE visual fidelity audit.

### Remote development checkpoints (recorded 2026-12-23)

Development moves from local-only to remote checkpoints on `design/transformation`, after a pre-push audit:
- history and outgoing commits;
- secrets and personal information, including screenshots and recordings;
- build artifacts and large files;
- GitHub Actions triggers;
- repository visibility.

The existing HUSK repository is public. Nothing is pushed until the operator approves public visibility or authorizes a private backup repository. After approval:
- push the existing branch with its history intact;
- run relevant regression tests before each push;
- never force-push without approval.

Prohibited throughout:
- pushing to `main` or merging into it;
- renaming the repository;
- releases, production tags or version bumps;
- changes to signing or updater infrastructure.

The Astra audit is still required before the final merge, migration and release.

### Release architecture option (recorded 2026-12-23; documentation only, not implemented)

A possible future arrangement, to be evaluated before any change to repository visibility or licensing:
- **Private Glyph source repository** holding all code and design history.
- **Public Glyph release repository** holding only compiled installers, release notes and signed updater metadata (`latest.json` and signatures).
- **Public documentation and issue reporting** in the release repository or a docs site, without exposing private source.

**Preconditions before anything moves:**
- Keep updater compatibility: existing installs read the current endpoint and verify with the current public key, so endpoints, key and metadata format must keep working or be redirected safely.
- Review licensing: the current license, contributions and third-party notices (`scripts/third-party-notices.mjs`). Reducing source visibility may need relicensing analysis, and code already published under the current license stays available under it.

The private migration is **not** authorized yet; Phase 13 remains unauthorized.

## Professional development capability matrix (filled in Phase 09)

One row per capability. Phase 09 fills every column from inspection of the code, not from memory. **Filled 2026-12-23: [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md)** (21 rows; P0 items drive 10A–10D).

| Column | Meaning |
|---|---|
| Capability | One of the audit areas above, split as needed |
| Current implementation | Files, commands and UI that exist today |
| Architecture | How it is built and what it depends on |
| Status | Existing / Partial / Missing |
| Limitations | Observed gaps |
| Required improvements | What Phase 10 must add or fix |
| Security | Boundaries, data exposure, approvals |
| Performance | Measured or expected cost |
| Dependencies | Other capabilities or external tools |
| Testing | Unit, integration, native and real-world checks |
| Priority | P0–P3 |
| Acceptance criteria | Observable conditions for done |

Initial rows to audit:

- Monaco editor; explorer; workspace management; Git.
- AI providers; CLI agents (Claude Code, Codex, Gemini CLI, Kimi Code).
- Task Mode; Terminal Pilot; Project Lens; AI Peek.
- Action Broker; MCP; file-edit proposals; approvals.
- Project memory and Vault; code search; context retrieval.
- Browser and preview; workflows and jobs; SSH and remote workspaces; Docker and Kubernetes.

## Acceptance (Phase 11)

**Hardening** ([PHASE11](PHASE11.md) §1–§4): per-window command access and a strict content security policy are built and verified natively (`31e68a0`, `de80a3d`). The acceptance projects below have not started.

**Projects:** representative controlled projects:

- React and TypeScript web;
- Rust and Tauri desktop;
- Kotlin Android;
- infrastructure automation;
- a multi-service repository.

**Workflow:** each project runs the whole workflow:

1. open the project;
2. understand its architecture;
3. request a meaningful feature;
4. review the plan;
5. modify multiple files;
6. run builds and tests;
7. investigate failures;
8. review the changes;
9. resolve the findings;
10. create a reviewed commit;
11. resume with another coding agent.

The question is whether essential work gets done without returning to another IDE. Limitations are documented honestly.

The infrastructure-automation project runs against synthetic fixtures only and exercises Production Guard (below); nothing destructive touches a real resource.

## About page and brand identity (recorded 2026-12-23, Phase 08C)

The About Glyph page still shows legacy HUSK branding, old positioning and a rigid dashboard layout. Phase 08C redesigns it completely.

- **Brand:** the approved F Refined Form Glyph logo, the Porcelain application icon (approved for 1.0.0 in place of the earlier Obsidian finish) and the custom lowercase wordmark. Remove legacy HUSK visual assets from user-facing About surfaces; keep internal compatibility identifiers where required.
- **Positioning:** a premium, terminal-native development and infrastructure workspace. Suggested headline "Your terminal. Reimagined."; suggested description "A terminal-native workspace for building software, understanding systems and working with intelligence." Principles: exceptional terminal experience; professional AI-assisted development; connected infrastructure and investigation tools; local-first architecture; no mandatory account or cloud dependency; user-controlled AI providers and coding agents. Advertise only what the current build actually ships.
- **Design (CORE, editorial):** prominent identity, refined typography, generous spacing, a restrained signature logo animation (reduced motion respected); actual version and build information; working update controls; what's new and release notes; documentation; keyboard shortcut discovery; privacy and security; open-source licenses and acknowledgements; issue reporting; developer attribution. No card walls, uppercase micro-labels, rigid grids or dashboard styling.
- **Integrity:** reuse the existing updater, documentation, repository and licensing architecture. No hardcoded versions, no fabricated update availability, existing controls preserved. Repository links must stay valid through the approved HUSK-to-Glyph repository migration; bundle identifiers, update endpoints and repository names do not change early. Accessible and responsive.
- **Astra (12):** brand consistency, truthful capability claims, updater behavior and link validity.

## Connections (recorded 2026-12-23, built in Phase 08B)

Settings gains a **Connections** section, built on the 08A Settings architecture. It is the single place to manage AI engines and external services. Ask Glyph's compact picker reads the same configuration, so there is no second source of truth.

**Constraints:**
- Glyph stays **account-free and local-first**: no Glyph SSO, registration, cloud authentication or account backend.

**Categories:**
- **Coding Agents** (Claude Code, Codex, Gemini, Kimi Code and other CLIs).
- **AI Providers** (API providers, local endpoints, custom compatible providers).
- **Developer Services** (existing Git hosting integrations).
- **Tool Connections** (existing MCP servers, where they apply).

**CLI agents:**
- Show detection, executable path, version, capabilities, model choice where supported, diagnostics, setup guidance, and enable/disable inside Glyph.
- Authentication status only where it can be read reliably, never fabricated. States: installed, authenticated, ready, unavailable, unknown.
- Reuse existing CLI sessions and official authentication flows.
- Never extract, copy or expose CLI tokens. Never install, update or authenticate automatically. Never make a billable request just to check status.

**API providers:**
- Reuse the existing provider configuration and keychain storage, endpoint settings and connection tests.
- Show API billing separately from CLI account-based usage.
- Never show keys in screenshots, logs or diagnostics.

**Safety:**
- Changing a connection never interrupts a running task or silently switches a conversation's provider.
- Disabling a connection inside Glyph is distinct from signing out of a CLI or revoking a credential. Glyph never signs users out of external apps.
- Discovery never sends terminal history, workspace files or credentials.
- Services that don't exist yet are recorded as future requirements, not built in 08B.

## Multi-account developer identity (recorded 2026-12-23; approved 2026-12-24)

**Approved (operator, 2026-12-24):** multi-account GitHub support, as the Git Identity Manager inside the existing Connections and Source Control architecture. It supports:
- several GitHub accounts configured at once, personal and organisation identities;
- account assignments per repository, with optional workspace defaults, remembered;
- explicit switching;
- awareness of the commit author and email, SSH and HTTPS authentication, and the signing identity where supported;
- a clear repository identity before committing or publishing.

Three identities stay distinct: GitHub API authentication, the Git author identity and the Git transport credentials.

Constraints:
- Glyph never silently switches the global GitHub CLI account. It never overwrites global Git configuration or modifies personal SSH configuration, and never exposes credentials.
- It uses secure credential storage and explicit authorization, and keeps repository isolation and the network-operation safeguards.

**Everyday switching without Settings (operator, 2026-12-24).** Everyday account and repository-identity switching never requires opening Settings. It is reached directly from:
- a refined account selector in Source Control's repository header;
- Command Center actions to switch GitHub accounts, change the commit identity and inspect the repository identity;
- the Context Bar's Git details, where appropriate;
- the commit and push review surfaces.

Settings → Connections stays responsible for adding, authenticating, removing and managing accounts. Each surface keeps the GitHub API identity, the commit author identity, the signing identity and the SSH or HTTPS transport visibly separate. Switching one never silently changes the others, and never affects an unrelated repository. CORE fidelity applies in all four appearances.

**Architecture in 08B:**
- The Connections data model must allow **several accounts per service**, each with a label, status, default flag and workspace or repository assignments. No single global account is assumed.

**Planned for the professional development and Git work (audit-first, Phase 09 onwards):**
- Multiple GitHub accounts: connect, label, default, switch, disconnect individually, review granted permissions, assign to workspaces and repositories. Evaluate GitHub CLI multi-account support and per-account API tokens first. Evaluated in PHASE10B §10: the GitHub CLI has one active account per host for the whole computer, so per-workspace accounts need Glyph-held tokens or a GitHub CLI configuration per workspace. That choice is the operator's.
- A **Git Identity Manager** that inspects:
  - API identity (account), commit author (name and email) and transport (SSH or HTTPS credentials) as separate things;
  - remotes;
  - signing;
  - repository-specific config.
  It detects verified mismatches and proposes corrections for review. It never rewrites git config, SSH config or remotes without explicit approval. Built in 10B for the commit author, signing, remotes and their transport (PHASE10B §10). The GitHub accounts part (several gh accounts, labels, one per repository or workspace, the account each push and request uses) is built and verified natively in four appearances (PHASE10B §12, 2026-12-25).
- Workspace-scoped switching and identity inspection in the Command Center, without interrupting terminal sessions or running Git operations. Inspection: *Show Git commit identity* (PHASE10B §10); switching waits for the decision above.
- GitLab and GitHub Enterprise are evaluated later, not built early. The pull request work (below) designs its provider adapter so GitLab merge requests can follow without a second review architecture.

**Security:**
- Platform secure storage; per-account isolation.
- Tokens, private keys and credential contents are never shown.
- Account credentials are never shared with AI providers or coding agents automatically.
- Never change global `gh` authentication silently. Disconnecting inside Glyph never revokes unrelated external sessions.

## Native pull request and code review experience (recorded 2026-12-24, 10B and 10C)

Operator brief: extend `GitReviewPanel`, Source Control, the Git provider integration and the approved multi-account architecture into a professional native pull request experience. Audit what exists first; do not build a competing Git client.

**Requirement:**
- **Navigation:** browse and filter pull requests:
  - open, draft, closed and merged;
  - authored by the current account;
  - awaiting the user's review, and assigned or requested reviews.

  Reached from Source Control and the Command Center.
- **Native PR workspace (CORE):**
  - the description and metadata;
  - source and destination branches;
  - changed files, with unified and side-by-side diffs;
  - commit history;
  - CI checks and any available failure details;
  - reviewers and review status;
  - discussion, inline review comments and review conversations;
  - mergeability and branch protection, where available.

  Provider data is real, and stale, unavailable and verified information are told apart.
- **Review actions:**
  - general and inline comments, and replies to review comments;
  - approve and request changes;
  - resolve conversations where authorized;
  - create regular and draft pull requests, and request reviewers;
  - explicit merge actions using the strategies the repository supports.

  The effective GitHub account is shown before any review is published or any remote mutation is made. Repository permissions, required checks and branch protection are respected. Nothing is approved, commented or merged automatically.
- **AI-assisted review:** with Ask Glyph and the existing structured code review (§4):
  - PR summaries, evidence-based findings, security review, regression analysis, test coverage review and draft inline comments;
  - findings are bound to real files, lines and the reviewed commit, and invalidated or revalidated when the PR changes;
  - AI-written comments go to GitHub only after explicit review by the user.
- **Local verification:** check out and test a PR in an isolated worktree (PHASE10B §4), without disturbing the current branch or uncommitted changes. Untrusted PR code is never run automatically.
- **Architecture and security:**
  - reuse Connections and the Git Identity Manager, with securely stored credentials and per-repository account assignments;
  - prefer the minimum permissions;
  - keep the GitHub API identity separate from the commit author and transport identities;
  - a provider adapter that GitLab merge requests can extend without duplicating the review architecture.
- **Verification:** CORE fidelity in all four appearances, using isolated repositories and authorized test accounts. Tests against mocked providers are reported separately from verification against a real remote.

**Scheduling:** after the Git Identity Manager, whose effective account every remote action shows. It starts with an audit of `GitReviewPanel` (it already loads a pull request's branch for AI review: PHASE10B §7), `IssuesPanel` and the provider code. Navigation, the workspace and the review actions belong to 10B. The AI-assisted review, bound to Task Mode's provenance, belongs to 10C.

**Constraint on real-remote verification:** no authorized GitHub test account is available to this run. Contacting GitHub with the operator's own account would also cross the standing boundary on production infrastructure. Real-remote verification is therefore recorded as blocked until an authorized test account is provided. Mocked-provider tests and local fixture repositories stand in, and are labelled as such.

## Production Guard and AI execution safety (recorded 2026-12-24; mandatory)

Operator brief: Glyph is used for real production operations: Kubernetes, OpenStack, SSH, Linux, cloud platforms and databases. Ask Glyph, Task Mode, external coding agents, workflows and automated integrations must never silently run dangerous commands or change production infrastructure. This is a mandatory security requirement and a release condition.

**Audit first.** Find every path through which AI can run commands, change files or make remote changes. Do not assume they share one approval mechanism. The paths to cover:
- the action broker, terminal execution and staging, and terminal target validation;
- Task Mode, Terminal Pilot and auto follow-up;
- MCP integrations and external CLI coding agents;
- workspace edit permissions and Context Bar adapters;
- the SSH and remote workspace architecture.

**Policy:** an extensible, per-environment execution policy with three levels:
- **Production protected:** analysis and reviewed suggestions only. AI cannot run anything directly.
- **Reviewed execution:** each command is approved on its own, explicitly.
- **Trusted development:** narrowly scoped automation with the permissions it needs.

Unknown or unclassified infrastructure gets the conservative behaviour. Protection is assigned explicitly by workspace, SSH host, Kubernetes context, cloud profile and other reliably identified targets. Production status is never inferred from a name alone.

**Execution review.** Before an infrastructure command is approved, the review shows the verified information available:
- the exact command;
- the target terminal and session, and whether the host is local or remote;
- the working directory;
- the Kubernetes context and namespace;
- the cloud account, profile, project and region;
- the Terraform workspace;
- the target resources;
- the expected operation and its potential impact.

Anything unknown or unverified is labelled as such. An approval is invalidated when the target, command, environment or relevant configuration changes. High-risk infrastructure operations never inherit broad development auto-apply permissions.

**Command safety:**
- Coverage: Kubernetes, Helm, OpenStack, AWS, Azure, Google Cloud, OCI, Terraform, Docker, Linux, SSH, databases, Git, Ansible and custom CLIs.
- Shell forms: shell wrappers, aliases, scripts, pipes, substitutions, chained commands and nested execution.
- Classification is a supplementary safeguard, not the security boundary. Unknown or ambiguous operations fail conservatively.

**External agents.** Audit whether signed-in CLI agents can run commands or reach infrastructure credentials outside Glyph's action broker. Production Guard is said to constrain an external process only where an enforceable isolation mechanism exists: process isolation, restricted credentials, workspace boundaries. Where isolation cannot be guaranteed, unrestricted agent execution is disabled in protected environments.

**Privacy.** Production logs, Kubernetes secrets, configuration files, credentials and customer information are never sent to an AI provider automatically. Explicit context review and secret filtering stay.

**Manual terminal use.** Commands the user types and runs are never interfered with. Production Guard governs AI-originated and automated actions.

**Verification.** Synthetic infrastructure fixtures only; destructive behaviour is never tested against real resources. The tests cover:
- attempted approval bypasses and stale approvals;
- context switches and SSH reconnects;
- command chaining and destructive commands;
- external agent execution and indirect mutations.

**Scheduling:**
- The read-only audit of today's execution paths: done 2026-12-24, [PRODUCTION_GUARD.md](PRODUCTION_GUARD.md).
- The six interim fixes the audit called for before 10C: done 2026-12-24, PRODUCTION_GUARD §7. The Pilot always asks over SSH and names where a step runs; a follow-up uses the conversation's model; Explain holds output that may hold a secret and Suggest leaves it out; auto-apply sends more protected paths to review; and the active pane follows the keyboard.
- **10C:** the policy, environment assignments, enforcement on every path the audit found, the execution review, approval invalidation and the external-agent restrictions. Task Mode and agent orchestration live in 10C.
- **10D:** verified target information from the Kubernetes, cloud and Terraform adapters, and the operate workflows.
- **11:** the infrastructure-automation acceptance project, on synthetic fixtures.
- **12:** a mandatory security gate in the Astra audit.
- **Release:** not before the enforceable protection boundaries and the unavoidable limitations are documented.

An existing path that the audit finds running or changing anything without explicit approval is treated as a defect, not deferred to 10C.

## Astra audit scope (Phase 12)

- **Foundations:** architecture, functional continuity, security, performance, accessibility.
- **Experience:** design, interaction and motion fidelity.
- **AI:** AI coding effectiveness, code review quality, agent orchestration.
- **Shipping:** upgrade compatibility, packaging, release readiness.
- **Everyday experience:** Beautiful Logs, command blocks, suggestions, snapshots, activity, smart paste, contextual selection and the other rows in [EVERYDAY_EXPERIENCE.md](EVERYDAY_EXPERIENCE.md).
- **Native terminal intelligence:** Command Composer, Glyph Prompt and Glyph Recall; one suggestion engine; observed, inferred and AI boundaries.
- **Command center and keyboard:** palette quality, keyboard responsiveness and focus continuity, and shell compatibility of history and shortcuts. See [COMMAND_CENTER.md](COMMAND_CENTER.md).
- **Terminal personalization:** onboarding, prompt customization, shell independence, configuration safety and the clean-install experience. See [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md).
- **Phase 08B security, shell and experience items:**
  - Clipboard privacy: private markers, best-effort secret skip, modes, no silent deletion, no automatic AI use.
  - Clipboard encryption at rest (`src-tauri/src/clipboard_vault.rs`, `src/clipboard/store.ts`): nonce uniqueness (random 96-bit per write), key generation (`SystemRandom`, 256-bit), authenticated encryption (AES-256-GCM with AAD), key separation (keychain only), atomic persistence (tmp + rename, 0600), concurrent access (serialized writes; two windows writing at once), interrupted-migration recovery and idempotency, fail-closed behavior with no plaintext fallback, missing-key handling, and the shared clear confirmation. Evidence: [phase08b/clipboard](../../design/review/phase08b/clipboard/README.md).
  - zsh-autosuggestions: the pause stays scoped to Glyph sessions and covered by real-zsh tests; no second engine.
  - The Setup Assistant never runs remote scripts.
  - The CORE right dock, its adaptive width and terminal reflow during animation.
  - Working set, Ask about this pane, the outline's End jump, workflow capture from observed commands and editor continuation: check each against the review-before-send and paths-only rules. See [PHASE08B.md](PHASE08B.md).
- **Local-first validation:** every terminal intelligence feature works with networking disabled and no provider configured.
- **Git experience:** sidebar fidelity in every theme, review and diff quality, identity isolation, safety (no automatic commit, push, merge or history change) and agent attribution.
- **Workspace sidebar:** header, explorer, Working Set, rail and status bar as one composition in every theme; Working Set categories, actions and split behaviour.
- **Tab management:**
  - Overflow at 3, 10, 25 and 50 tabs.
  - Indicators that show only observed state.
  - The Tab Navigator, and grouping if built.
  - Unsaved-file protection on close and quit.
  - Overflow never closes, recreates or ends a session.
- **Repository awareness:** consistent repository, branch, detached HEAD, changes, upstream, worktree, identity and scope across every surface; per-task provenance; stale approvals invalidated after a branch or worktree change; no inferred protection, authentication or sync status.
- **Native interaction checks (real pointer, not unit tests):** the outstanding list in HANDOFF.md: hover row actions in Ask Glyph and the Working Set, detached Details expansion, detached Save note.
- **Ask Glyph fidelity:** the major visual fidelity requirement above, including response provenance parity across docked, full and detached views.
- **Theme identity:** Graphite, Carbon, AMOLED and Light each reviewed for visual fidelity, accessibility and contrast, with native evidence.
- **Pull requests and code review:** navigation, the PR workspace, review actions shown with the effective account, AI findings bound to revisions, isolated worktree checkout, and mocked-provider evidence kept apart from real-remote verification.
- **Production Guard (mandatory security gate):** every AI and automated execution path is under the environment policy, external agents included. Tests on synthetic fixtures cover bypass attempts, stale approvals, context switches, SSH reconnects, chained and nested commands, destructive commands and indirect mutations. The enforceable boundaries and the unavoidable limitations are documented. Release waits on this gate.
- **Connections and identity:** connection management; CLI authentication safety (no token extraction, no automatic installs or sign-ins, no billable status checks); provider isolation; multi-account isolation; identity correctness (API, author and transport kept separate); credential safety; migration compatibility.

## Remember this fix removed (recorded 2026-12-23, Phase 08C)

The operator removed Remember this fix as a standalone capability, an explicit exception to preserving every HUSK feature. Saved records stay on the device unchanged and are reachable read-only from the Command Center as workflow drafts. No replacement feature is to be introduced under another name. Details and the dependency audit: [PHASE08C.md](PHASE08C.md#remember-this-fix-removed-operator-instruction-2026-12-23).
