# HUSK → Glyph · continuity and innovation matrix

Scope: production source at 821c07c (tag v0.8.17, not a published release), CORE studies through f05f100, separate parent Home experiment. No prior full matrix found in design-transformation; BASELINE, CORE, NATIVE and FIDELITY were partial evidence. This is a capability audit and acceptance contract, not a claim of implemented parity. All rows are mandatory to preserve unless marked W. No Phase 05 implementation.

P = production behavior to retain, including any documented failures. N = related native prototype interaction tested, not the whole feature. B = concept/partial browser or visual treatment only, no end-to-end proof. W = unmerged experiment; preserve separately. Paths relative to src; native modules under src-tauri/src. Re-run node design/preflight/coverage.cjs for exact command mapping and source checks. Read together with docs/*.md and docs/design-transformation.

## Functional improvements proposed for review, not new services

| Candidate / evidence | Dependency, outcome and acceptance gate |
|---|---|
| Resume a workspace rather than rerun it · browser Home and parent W | Map a split miniature to saved identities and fresh-shell checkpoints. One deliberate resume restores layout and selected pane; no replay, network or disk scan on arrival. Link jobs, recent notes, machine health and explicit storage exploration only after parent merge review. |
| Session outline · native bookmark, browser change links | Index retained command boundaries by session and generation. Jump to actual output, then inspect a changed file or draft a follow-up without rescanning logs. Disable expired anchors; label temporal association rather than implying causation. No independent history store. |
| Focus and return · native | Preserve active editor, pane, scroll position, draft and selection across split, palette, Focus and sidebar. Restore prior layout and keyboard target in one action. No extra PTY, resize storm or accidental detach. |
| Shared contextual inspector · browser and native | Use one optional secondary area for outline, changed files, logs or review. Drop secondary detail before compressing the terminal. Test around 960/1152 CSS px, zoom, narrow vertical split and side-by-side fallback. Restore user intent when width returns. |
| Ask about pane · browser plus paired native chat fixture | Freeze source ID, host, cwd and range as an inspectable, removable chip. Move between paired, full and detached views without copying hidden context. One prompt, one request, one review owner. Reject stale targets. |
| Review without losing place · simulated | Link Needs you to the requesting action and return to its source after explicit review. Track Task stages and optional mark motion from existing lifecycle only. Verify no unrelated approval, no fake activity, no loss on cancellation. |
| Stable navigation and workflow handoff · browser | Keep rail and workspace identity while sidebar changes to conversations, project switcher or preferences. Carry observed commands into an editable workflow preview. No automatic selection, saving or execution. |
| Appearance rehearsal · browser and native | Preview typography, Quiet/Dense/Daily settings and motion in place with revert. Carbon provisional; Glass/Noir exploratory. Switching Geist/Inter, density or material leaves the terminal font, line height, scrollback, padding, zoom and ANSI intact. |
| Accessible continuity · native and browser | Keep visual anchors during transitions, one-load startup identity only, zero interaction delay. Require reduced motion, tab order, VoiceOver, visible focus, contrast, 1×/2× and 200% zoom tests. |

Evidence: design/core/{controls,workspace,surfaces}.js, design/native/{main,terminal,chat}.tsx and capture.ts. Native shell uses temporary zsh and production rendering, not personal startup. AI is offline fixture; scratch is not Monaco. No assumption that a simulated dialog, status or action actually integrates.

## Shell, navigation and terminal

| ID | State | Capability | Reuse under src/ | Integration / improvement | Regression checks |
|---|---|---|---|---|---|
| 1 | P | First run, profile, Welcome replay, setup | `welcome`, `App.tsx` | Keep first run separate from Home; resume only on request | Repeat launch, skip, new profile; no extra shell |
| 2 | N | Native chrome, menu, window movement, sidebar, status and keyboard routing | `shell`, `header`, `shortcuts`, `App.tsx` | Stable rail and workspace name; preserve OS accelerators | Mac undo, Windows/Linux controls, keyboard-only, zoom, narrow |
| 3 | N | Command palette, recent/pinned sources, paths, shortcuts, quick switch | `command-palette`, `command-palette/tabNavigator.ts` | One search entry; surface destination before action | Escape restores prior element; no command from navigation; IME |
| 4 | B | Workspace roots, folder selection, project switching | `workspace`, `explorer` | Scope switcher with draft and stale-context warning | Switch A/B with dirty editors, SSH, pending chat |
| 5 | N | Tab create, select, pin, rename, reorder, close, overflow | `useTerminalTabs.ts`, `TerminalStack.tsx` | Preserve keyed host and visible active tab | Many tabs, running jobs, close guard, stable PTY IDs |
| 6 | N | Nested splits, resize, pane focus, zoom, move pane to tab | `terminalPanes.tsx`, `terminal/TerminalPaneHeader.tsx` | Focus hides chrome; zoom and detach remain distinct | Four panes, restore layout, same processes and text |
| 7 | N | PTY spawn, attach, ACK, write queue, resize, capture, exit | `terminal/registry.ts`, `Terminal.tsx` | Retain Rust pty.rs and output backpressure, never recreate for style | Burst, suspended window, reopen, process death, no double input |
| 8 | P | Wake, reconnect, session restoration and checkpoints | `terminal/sessionLifecycle.ts`, `terminal/sessionWake.ts` | Differentiate live shell from restored directory/output | Sleep/wake, lost PID, SSH disconnect; never replay commands |
| 9 | N | Shell initialization, login profile, markers, cwd, command status and helpers | `terminal/shellCommandMarkers.ts`, `terminal/promptTracker.ts` | Keep shell_init.rs, scripts and husk commands; outline consumes real events | zsh, Bash, fish, PowerShell, wrapped prompts, missing markers |
| 10 | N | Typography, rendering, ANSI, cursor, welcome art, terminal pet | `styles`, `terminal/TerminalWelcome.tsx`, `terminal/TerminalPet.tsx` | Independent UI and xterm options; respect personalized name | Block/bar/underline, blink, Unicode, bold, density and theme |
| 11 | P | Selection, clipboard paste, links, right-click, autocomplete and draft staging | `Terminal.tsx`, `terminal/useAutocomplete.ts`, `terminal/promptDraft.ts` | Local contextual actions without stealing shell input | Ctrl+C, multiline paste, foreign host, busy prompt, F6 |
| 12 | P | Command history, saved shell history, Ctrl+R and output find | `TerminalHistory.tsx`, `shellHistory.ts`, `terminal/historySearch.ts` | Keep recency, local vs SSH and search scopes distinct | Duplicates, old matches, SSH native Ctrl+R, never auto-submit |
| 13 | P | Scrollback, clear vs erase, archived output, retention and recovery | `terminal/scrollbackArchive.ts`, `terminal/scrollbackClear.ts`, `terminal/scrollbackPersistence.ts` | Checkpoint labels and deletion controls stay reachable | Opt-out, expiry, restart, alternate screen, clear with draft |
| 14 | N | Scrollbar, preview scrub, reading place, latest, command jumps | `terminal/scrollNavigation.ts`, `terminal/outputFlow.ts` | Add optional outline/bookmarks using retained buffer anchors | Live tail, resize, reflow, eviction, keyboard and Alt drag |
| 15 | P | Beautiful Logs, levels, frozen Explore, tables, charts, headings | `terminal/TerminalLogs.tsx`, `terminal/outputExplore.ts` | Inspector links frozen findings to source, not changing row indices | CSV/JSON invalid, truncated, live append, clipped selections |
| 16 | P | Failure hints and retry (saved fixes removed in 08C; legacy records via `workflows/legacySavedFixes.ts`) | `terminal/failureStore.ts`, `terminal/retryFailure.ts`, `workflows/legacySavedFixes.ts` | Legacy fixes listed read-only in the Command Center as workflow drafts | Wrong host/cwd, incomplete markers, redaction, delete |
| 17 | P | Environment, sensitive output, port, Git and task strips (standalone next-step strip removed 2026-12-23 by operator decision; Ask Glyph Auto follow-up is separate and kept) | `terminal/envSignals.ts`, `terminal/sensitiveOutputStore.ts`, `terminal/portStore.ts` | Consolidate low priority hints without hiding warnings | Conflicting signals, stale tabs, no automatic action |
| 18 | P | Bottom bar, pinned/detected tools, context details and system vitals | `terminal/statusBarAdapters.ts`, `terminal/vitals`, `statusbar` | Keep machine vs host labels and local-only detection | CPU, RAM, battery absent, clock, load, remote, unpin |
| 19 | W | Home, resume, recent work, notes, bookmarks, jobs, disk exploration | `workspace` | Parent-only src/home and storage.rs; combine with split miniature after separate review | Permission denial, cancel scan, symlinks, no auto scan, no fake live state |

## Workspace and tools

| ID | State | Capability | Reuse under src/ | Integration / improvement | Regression checks |
|---|---|---|---|---|---|
| 20 | P | Files tree, follow/pin root, hidden, refresh, reveal, properties | `explorer`, `fs.ts` | Stable tree selection and metadata in inspector | Case, aliases, deep tree, stale path, hidden changes |
| 21 | P | Create, copy, move, rename, Trash and delete | `explorer`, `fs.ts` | Keep native fs.rs boundaries and operation previews | Collision, symlink, permission denial, Trash unavailable |
| 22 | P | Recursive file and content search | `explorer` | Keep workspace_search.rs cancellation, errors and limits | Huge/binary content, changed root, late result, no CLI |
| 23 | B | Monaco tabs, pin, dirty save, Vim, minimap, find/replace, typography | `editor` | Replace prototype scratch only with real model identities | Unsaved close, multi-root same names, reload, IME, cursor |
| 24 | P | Preview, diffs and proposed edits | `preview`, `diff` | Retain read-only preview and source labels | Large/binary file, stale diff, cancel, focus return |
| 25 | B | Git status, staged vs working, hunk staging, conflicts and diffs | `git`, `git/patches.ts` | Expose reviewed changes in outline via git_patch.rs | Partial staging, Windows index, unmerged, worktree aliases |
| 26 | P | Git commit, branches, upstream, stash, incoming/outgoing, pull and push | `git/workspaceActions.ts`, `git/client.ts` | Keep mutating actions scoped and freshly checked | Dirty switch, FF-only, no force, apply-kept stash |
| 27 | P | History graph, issue links, GitHub PR/checks and GitLab review | `git`, `github-issues` | Explicit gh reads; browser handoff uses actual host | Offline, missing gh, enterprise URL, hidden panel polling |
| 28 | P | Vault Markdown, folders, recent, search, dock, editor, AI notes | `notes` | Keep draft while switching sidebar; link excerpts back to context | Autosave failure, rename, move, long list, recover |
| 29 | P | Bookmarks and clipboard history | `bookmarks`, `clipboard` | Differentiate persistent locations from transient terminal anchors | Remove stale target, filter, copy, sensitive text not attached |
| 30 | P | Embedded browser, history, open external, bounds and visibility | `browser` | Preserve native browser.rs child layering; hide beneath modal | URL normalization, resize, close, overlay, focus |
| 31 | P | Timeline search, detail, paging, copy and workspace clear | `timeline` | Use real event IDs; preserve redaction and lifetime limits | Multiline, old format, 90-day range, deletion scoped |
| 32 | B | Commands, pins, aliases, linked scripts, workflow drafts and inputs | `workflows` | Keep import/export and exact expanded review before run | Version conflict, quoting, cwd change, no silent execution |
| 33 | P | Workflow inference, append, timeline capture, AI code selection | `workflows`, `ai/workflowProposals.ts` | Show chronological diff before editing saved routine | Dismissal, redaction, duplicate, complex block, step cap |
| 34 | P | Background jobs, logs, stop and removal | `jobs` | Expose actual jobs.rs handles and observed state on Home | PID reuse, exit, late output, remove while active |
| 35 | P | Tools hub, helper detection/setup, missing CLI, custom JSON plugins | `tools-hub`, `plugins`, `settings/files/ToolsFile.tsx` | Retain trust/review and local row staging only | Invalid definition, opt-in refresh, hide, no overlapping work |
| 36 | P | Developer tools: JSON, JWT, Base64, URL, UUID, time | `dev-tools` | Keep transforms local; no implicit assistant context | Malformed input, Unicode, copy failure, date units |
| 37 | P | Authenticator, secret storage and timed codes | `totp`, `secrets.ts` | Protect codes from previews and recordings | Locked keychain, rollover, delete, clock drift |
| 38 | P | Listening ports and stop review | `ports` | Bind actions to current process, not just port | Rebound port, denied stop, refresh |
| 39 | P | Docker containers, images, detail, stats, logs and lifecycle | `docker` | Show selected engine beside destructive review | Daemon offline, changed context, stop/remove cancel |
| 40 | P | Kubernetes config, namespace, access and resource navigation | `kubernetes` | Preserve kubeconfig.rs, access checks and last resource | Missing CLI, denied namespace, stale cluster, context switch |
| 41 | P | Pods, owner chains, services, ingress, jobs, storage, logs, YAML and explain | `kubernetes/podDiagnostics.ts`, `kubernetes/ConfigAndStoragePanels.tsx` | Link observed health to resource; keep secrets masked | Multi-container, previous logs, missing owner, sensitive fields |
| 42 | P | Tailscale devices, settings, connectivity and SSH handoff | `tailscale` | Keep native preferences and explicit target preview | Signed out, unavailable device, stale peer |
| 43 | P | SSH config/hosts, remote shells, remote file roots and scoped operations | `remote`, `remotes`, `terminal/remoteShell.ts` | Preserve host identity across panes and reviews | Disconnect, password prompt, home resolution, local fallback prohibited |
| 44 | P | SFTP preview, host verification, navigation, transfer, progress and cancel | `remote/sftpTransfers.ts`, `remotes/SftpView.tsx` | Keep separate explicit SFTP consent and recursive operation review | Changed host key, overwrite, interrupted upload, partial directory |
| 45 | P | Port forwards and lifecycle | `remotes/PortForwardDialog.tsx` | Retain port_forward.rs ownership and explicit stop | Bind failure, duplicate, reconnect, orphan cleanup |

## Chat, Task and permissions

| ID | State | Capability | Reuse under src/ | Integration / improvement | Regression checks |
|---|---|---|---|---|---|
| 46 | N | Docked, paired and full Chat, named sessions and composer drafts | `terminal/TerminalAiComposer.tsx`, `ai/AiTabPanel.tsx`, `ai/sessionStore.ts` | One conversation owner, one message stream, pane-bound return | Type, pair, switch, cancel and restore without duplicate request |
| 47 | P | Detachable Ask, privacy, always-on-top and redock | `ai/ChatWindow.tsx`, `ai/popout.ts`, `ai/useChatWindow.ts` | Project same archive and reviews across windows | Second monitor, close during streaming, hidden content, no lost draft |
| 48 | P | Transactional archive, retry queue, migration and close flush | `ai/sessionPersistence.ts`, `ai/textBatch.ts` | Keep storage keys and write batching | Interrupted save, legacy migration, restart with pending work |
| 49 | N | Markdown, tables, code, copy/save/run, terminal return and follow-up | `ai/MarkdownText.tsx`, `terminal/composerCodeBlocks.ts`, `ai/commandFollowup.ts` | Same renderer across surfaces; results linked to observed command | Partial fences, multiple commands, stale terminal, no auto-run |
| 50 | B | Context inspector, chips, selection, command results, files and images | `ai/ContextInspector.tsx`, `ai/contextItems.ts`, `ai/requestContext.ts` | Preview exact bounded payload and omitted history before send | Remove chip, secret detection, budget, unsupported CLI images |
| 51 | P | Providers, access mode, model selection, API tool loops, local models | `ai/providers.ts`, `ai/client.ts`, `ai/localRuntime.ts` | Retain model capability routing, keychain and visible provider | Offline, retry, rate limit, no silent provider switch |
| 52 | P | Signed-in Claude Code, Codex, Gemini CLI, Kimi Code | `ai/cliProvider.ts`, `ai/subscriptionActions.ts` | Keep ai_cli.rs process control and brokered proposals | Per provider: unavailable, auth expiry, cancel process, malformed output |
| 53 | P | Personas, agent files, prompts, model overrides, instructions, memory | `ai/agents.ts`, `ai/agentFiles.ts`, `ai/projectMemory.ts`, `ai/huskContext.ts` | Request-scoped project and personal context; keep defaults | Agent switch, disabled memory, wrong workspace, agent override |
| 54 | P | Project Lens, local/remote workspace, references, codebase index | `ai/projectLens.ts`, `ai/remoteProjectLens.ts`, `ai/codebaseSearch.ts`, `ai/fileReferences.ts` | Removable bounded introduction; explicit rebuild | Ignored secrets, offline host, symlink scope, large project |
| 55 | P | Action Broker, scoped reads/edits, auto-apply opt-in, diffs and undo | `ai/actionBroker.ts`, `ai/workspaceScope.ts`, `ai/pendingEdits.ts` | Keep native path checks, provider parity and review authority | Denied edit, stale file, changed scope, undo conflict, new file |
| 56 | B | Needs you, pending reviews, allow/reject, navigation and cancellation | `ai/reviewQueue.ts`, `ai/reviewNavigation.ts`, `ai/requestLifecycle.ts` | Expose pending count without granting authority | Wrong chat, late response, double approve, hidden approval |
| 57 | P | MCP servers, GitHub integration, tools and permissions | `mcp`, `ai/pendingMcpExecution.ts`, `settings/files/McpFile.tsx` | Retain native mcp.rs transport and read-only defaults | No remote mutation before approval, timeout, disconnect |
| 58 | B | Task objectives, stages, checks, pause, resume, finish and stop | `ai/taskMode.ts`, `ai/taskFollowupReply.ts` | Use evidence receipts, never scripted progress | Restart paused, missing exit, cancellation mid-step |
| 59 | P | Terminal Pilot, Task terminal steps and SSH Diagnose | `ai/terminalPilot.ts`, `terminal/TerminalPilot.tsx`, `ai/terminalTarget.ts` | One supervised command at a time in verified scope | Busy prompt, protected environment, missing markers, SSH boundary |
| 60 | P | AI Peek, Explain here, Ask more, save excerpt, screen selection | `ai/screenAssist.ts`, `ai/screenSelection.ts`, `terminal/TerminalSelectionActions.tsx` | Keep selection-only analysis separate from full context | Secret block, changed source, disabled AI, late answer |
| 61 | P | Command review, tweak, staging, shell suggestions, explain failure | `ai/commandReview.ts`, `terminal/stageScreenCommand.ts`, `terminal/FailureStrip.tsx` | Original vs proposed command and explicit staging only | Never press Enter or overwrite input; unverified target copy only |
| 62 | P | History recall and Log Highlights | `ai/historyRecall.ts`, `ai/logHighlights.ts` | Frozen, reviewed samples with real source links | Unchecked lines excluded, invented result rejected, live append |

## Personalization and operational continuity

| ID | State | Capability | Reuse under src/ | Integration / improvement | Regression checks |
|---|---|---|---|---|---|
| 63 | B | Settings search, saved state, dedicated window, drafts | `settings`, `settingsWindow.ts` | Keep nativeConfig, config.rs and cross-window updates | Concurrent edits, invalid TOML, dirty draft, save failure |
| 64 | B | Appearance, Graphite, Pitch Black, Light, accents and presets | `settings/files/AppearanceFile.tsx`, `styles` | Preview Carbon and alternatives without changing ANSI | Cancel preview, reset, contrast, old theme and palette retention |
| 65 | B | Typography, density, wallpaper cycling, panels, effects and motion | `settings/preferences.ts`, `styles`, `App.tsx` | Preserve stored values even for legacy controls; preview not persistence | Restart, reduced motion, wallpaper disabled and unavailable |
| 66 | P | Privacy, permissions, retention, diagnostics and crash reporting | `settings/files/PrivacyFile.tsx`, `settings/files/CrashFile.tsx` | No implicit reporting or new permissions | Opt-out, delete only chosen data, redact diagnostic output |
| 67 | P | Encrypted backup/transfer, restore preview and exclusions | `cloud-sync`, `settings/files/SyncFile.tsx` | Retain existing format, compatibility and secrets boundary | Wrong passphrase, unsupported version, cancellation and rollback |
| 68 | P | About, update checks, restart, release and installation continuity | `updater.ts`, `settings/files/ManifestFile.tsx` | See updater.md; retain app identity, existing keys and paths | Missing feed, interrupted install, old-to-new upgrade, signed rollback |

## Release gates after approval

1. Baseline on the same machines first. Require repository CI, existing frontend tests and Rust suites on a clean integration branch. Include macOS ARM/Intel, Windows path aliases and Linux. Run offline, AI-disabled, permission-denied and missing-tool cases. Block on any unreachable production route, lost draft, duplicated PTY/request or expanded authority.
2. Stress split/tab churn, long output, sleep and idle sessions for a full working day. Compare first prompt, keystroke-to-render p95, memory plateau, queue backlog, dropped input and frame pacing against production, not the stripped-down study. No unexplained regressions. Test keyboard, IME, clipboard and live resize manually.
3. Use disposable repositories, SSH targets, test clusters, test profiles and mock providers before controlled real integrations. Verify API and four CLI modes through the same review policy. Cover update and data continuity separately. Record evidence per row, platform and build; failures remain open. This pass did not run those future integration tests.
