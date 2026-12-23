# Glyph · implementation ledger

[Required original gates, paths and dependencies](../../design/preflight/continuity.md) · [128 commands mapped by group](../../design/preflight/native-commands.tsv). Same IDs. Checked via `node design/preflight/coverage.cjs`: 68 groups, 150 source references, 128 registered commands. Process relaunch is a plugin permission, not another custom handler.

Implementation refers to the existing baseline or the named partial improvement. Integration is against production, not the study. Regression column records targeted evidence only; fixture and study results do not close a group. Before closing each row, attach platform/build and results for **all** original checks including failure paths. Preserve separate Home work.

| ID | Group | Implementation | Integration | Regression |
|---|---|---|---|---|
| 1 | First run, profile, Welcome replay, setup | Retain baseline | Pending | Pending |
| 2 | Native chrome, menu, window movement, sidebar, status and keyboard routing | Baseline + partial study | Pending | Focus return · study only |
| 3 | Command palette, recent/pinned sources, paths, shortcuts, quick switch | Baseline + partial study | Pending | Palette return · study only |
| 4 | Workspace roots, folder selection, project switching | Baseline + design only | Pending | Pending |
| 5 | Tab create, select, pin, rename, reorder, close, overflow | Retain baseline | Pending | Pending |
| 6 | Nested splits, resize, pane focus, zoom, move pane to tab | Baseline + partial study | Pending | Split and Focus · study only |
| 7 | PTY spawn, attach, ACK, write queue, resize, capture, exit | Baseline + partial study | Pending | Real PTY and resize · study only |
| 8 | Wake, reconnect, session restoration and checkpoints | Retain baseline | Pending | Pending |
| 9 | Shell initialization, login profile, markers, cwd, command status and helpers | Baseline + partial study | Pending | OSC boundaries · study only |
| 10 | Typography, rendering, ANSI, cursor, welcome art, terminal pet | Baseline + partial study | Pending | Density invariant · study only |
| 11 | Selection, clipboard paste, links, right-click, autocomplete and draft staging | Baseline + partial study | Pending | Selection and paste · study only |
| 12 | Command history, saved shell history, Ctrl+R and output find | Retain baseline | Pending | Pending |
| 13 | Scrollback, clear vs erase, archived output, retention and recovery | Baseline + partial study | Pending | 2k lines retained · study only |
| 14 | Scrollbar, preview scrub, reading place, latest, command jumps | Baseline + partial study | Pending | Outline navigation · study only |
| 15 | Beautiful Logs, levels, frozen Explore, tables, charts, headings | Retain baseline | Pending | Pending |
| 16 | Failure hints and retry (saved fixes and library removed in 08C, approved exception) | Retain baseline; saved fixes removed | Pending | Pending |
| 17 | Environment, sensitive output, port, Git, task and next-step strips | Retain baseline | Pending | Pending |
| 18 | Bottom bar, pinned/detected tools, context details and system vitals | Retain baseline | Pending | Pending |
| 19 | Home, resume, recent work, notes, bookmarks, jobs, disk exploration | Separate experiment | Await merge review | Pending |
| 20 | Files tree, follow/pin root, hidden, refresh, reveal, properties | Retain baseline | Pending | Pending |
| 21 | Create, copy, move, rename, Trash and delete | Retain baseline | Pending | Pending |
| 22 | Recursive file and content search | Retain baseline | Pending | Pending |
| 23 | Monaco tabs, pin, dirty save, Vim, minimap, find/replace, typography | Baseline + design only | Pending | Pending |
| 24 | Preview, diffs and proposed edits | Retain baseline | Pending | Pending |
| 25 | Git status, staged vs working, hunk staging, conflicts and diffs | Baseline + design only | Pending | Pending |
| 26 | Git commit, branches, upstream, stash, incoming/outgoing, pull and push | Retain baseline | Pending | Pending |
| 27 | History graph, issue links, GitHub PR/checks and GitLab review | Retain baseline | Pending | Pending |
| 28 | Vault Markdown, folders, recent, search, dock, editor, AI notes | Retain baseline | Pending | Pending |
| 29 | Bookmarks and clipboard history | Retain baseline | Pending | Pending |
| 30 | Embedded browser, history, open external, bounds and visibility | Retain baseline | Pending | Pending |
| 31 | Timeline search, detail, paging, copy and workspace clear | Retain baseline | Pending | Pending |
| 32 | Commands, pins, aliases, linked scripts, workflow drafts and inputs | Baseline + design only | Pending | Pending |
| 33 | Workflow inference, append, timeline capture, AI code selection | Retain baseline | Pending | Pending |
| 34 | Background jobs, logs, stop and removal | Retain baseline | Pending | Pending |
| 35 | Tools hub, helper detection/setup, missing CLI, custom JSON plugins | Retain baseline | Pending | Pending |
| 36 | Developer tools: JSON, JWT, Base64, URL, UUID, time | Retain baseline | Pending | Pending |
| 37 | Authenticator, secret storage and timed codes | Retain baseline | Pending | Pending |
| 38 | Listening ports and stop review | Retain baseline | Pending | Pending |
| 39 | Docker containers, images, detail, stats, logs and lifecycle | Retain baseline | Pending | Pending |
| 40 | Kubernetes config, namespace, access and resource navigation | Retain baseline | Pending | Pending |
| 41 | Pods, owner chains, services, ingress, jobs, storage, logs, YAML and explain | Retain baseline | Pending | Pending |
| 42 | Tailscale devices, settings, connectivity and SSH handoff | Retain baseline | Pending | Pending |
| 43 | SSH config/hosts, remote shells, remote file roots and scoped operations | Retain baseline | Pending | Pending |
| 44 | SFTP preview, host verification, navigation, transfer, progress and cancel | Retain baseline | Pending | Pending |
| 45 | Port forwards and lifecycle | Retain baseline | Pending | Pending |
| 46 | Docked, paired and full Chat, named sessions and composer drafts | Baseline + partial study | Pending | Offline draft · study only |
| 47 | Detachable Ask, privacy, always-on-top and redock | Retain baseline | Pending | Pending |
| 48 | Transactional archive, retry queue, migration and close flush | Retain baseline | Pending | Pending |
| 49 | Markdown, tables, code, copy/save/run, terminal return and follow-up | Retain baseline | Pending | Pending |
| 50 | Context inspector, chips, selection, command results, files and images | Baseline + design only | Pending | Pending |
| 51 | Providers, access mode, model selection, API tool loops, local models | Retain baseline | Pending | Pending |
| 52 | Signed-in Claude Code, Codex, Gemini CLI, Kimi Code | Retain baseline | Pending | Pending |
| 53 | Personas, agent files, prompts, model overrides, instructions, memory | Retain baseline | Pending | Pending |
| 54 | Project Lens, local/remote workspace, references, codebase index | Retain baseline | Pending | Pending |
| 55 | Action Broker, scoped reads/edits, auto-apply opt-in, diffs and undo | Retain baseline | Pending | Pending |
| 56 | Needs you, pending reviews, allow/reject, navigation and cancellation | Baseline + design only | Pending | Pending |
| 57 | MCP servers, GitHub integration, tools and permissions | Retain baseline | Pending | Pending |
| 58 | Task objectives, stages, checks, pause, resume, finish and stop | Baseline + design only | Pending | Pending |
| 59 | Terminal Pilot, Task terminal steps and SSH Diagnose | Retain baseline | Pending | Pending |
| 60 | AI Peek, Explain here, Ask more, save excerpt, screen selection | Retain baseline | Pending | Pending |
| 61 | Command review, tweak, staging, shell suggestions, explain failure | Retain baseline | Pending | Pending |
| 62 | History recall and Log Highlights | Retain baseline | Pending | Pending |
| 63 | Settings search, saved state, dedicated window, drafts | Baseline + design only | Pending | Pending |
| 64 | Appearance, Graphite, Pitch Black, Light, accents and presets | Baseline + design only | Pending | Pending |
| 65 | Typography, density, wallpaper cycling, panels, effects and motion | Baseline + partial study | Pending | UI density · study only |
| 66 | Privacy, permissions, retention, diagnostics and crash reporting | Retain baseline | Pending | Pending |
| 67 | Encrypted backup/transfer, restore preview and exclusions | Retain baseline | Pending | Pending |
| 68 | About, update checks, restart, release and installation continuity | Updater repaired locally | Local build only | Fixtures pass; signed upgrade open |

## Approved incremental improvements

None integrated into production. Each requires its own end-to-end regression pass.

| ID | Work and evidence | Acceptance gate |
|---|---|---|
| I1 · Design only | Resume a workspace rather than rerun it · browser Home and parent W | Map a split miniature to saved identities and fresh-shell checkpoints. One deliberate resume restores layout and selected pane; no replay, network or disk scan on arrival. Link jobs, recent notes, machine health and explicit storage exploration only after parent merge review. |
| I2 · Real OSC navigation study | Session outline · native bookmark, browser change links | Index retained command boundaries by session and generation. Jump to actual output, then inspect a changed file or draft a follow-up without rescanning logs. Disable expired anchors; label temporal association rather than implying causation. No independent history store. |
| I3 · Native split study | Focus and return · native | Preserve active editor, pane, scroll position, draft and selection across split, palette, Focus and sidebar. Restore prior layout and keyboard target in one action. No extra PTY, resize storm or accidental detach. |
| I4 · Partial responsive study | Shared contextual inspector · browser and native | Use one optional secondary area for outline, changed files, logs or review. Drop secondary detail before compressing the terminal. Test around 960/1152 CSS px, zoom, narrow vertical split and side-by-side fallback. Restore user intent when width returns. |
| I5 · Offline fixture | Ask about pane · browser plus paired native chat fixture | Freeze source ID, host, cwd and range as an inspectable, removable chip. Move between paired, full and detached views without copying hidden context. One prompt, one request, one review owner. Reject stale targets. |
| I6 · Simulated | Review without losing place · simulated | Link Needs you to the requesting action and return to its source after explicit review. Track Task stages and optional mark motion from existing lifecycle only. Verify no unrelated approval, no fake activity, no loss on cancellation. |
| I7 · Design only | Stable navigation and workflow handoff · browser | Keep rail and workspace identity while sidebar changes to conversations, project switcher or preferences. Carry observed commands into an editable workflow preview. No automatic selection, saving or execution. |
| I8 · Partial density study | Appearance rehearsal · browser and native | Preview typography, Quiet/Dense/Daily settings and motion in place with revert. Carbon provisional; Glass/Noir exploratory. Switching Geist/Inter, density or material leaves the terminal font, line height, scrollback, padding, zoom and ANSI intact. |
| I9 · Partial keyboard checks | Accessible continuity · native and browser | Keep visual anchors during transitions, one-load startup identity only, zero interaction delay. Require reduced motion, tab order, VoiceOver, visible focus, contrast, 1×/2× and 200% zoom tests. |

Carbon is the selected baseline. The outline retains up to 40 markers per pane and displays the last six, not a durable command history. Future integration must use production session generations and existing retention rules. Shell markers never confer execution permission.

## Phase 06 continuity · 2026-12-22

Production integration (see [PHASE06.md](PHASE06.md)). "Carbon integrated" means the production component now carries the Glyph treatment with its implementation unchanged. Rows not listed are untouched and remain reachable in Glyph Dev. Native evidence is macOS debug only; no row is closed yet.

| ID | Phase 06 integration | Regression evidence |
|---|---|---|
| 2 | Header lockup, Ask Glyph, Carbon header/rail/footer; drag region kept | Unit (AppHeader, shell scope) · native captures |
| 3 | Palette restyled by tokens only | Native `files:` search → open |
| 5 | AI tab renamed; Carbon tab row | Native ⌘T, ⌘1 (terminal focus); ⌘1–9 inert from Monaco (pre-existing, Phase 07) |
| 6, 7 | Unchanged code; Carbon well only | Native ⌘D split, three PTYs, resize 900–1600 without output loss; theme switch keeps session (unit) |
| 8 | Unchanged | Native "layout restored · fresh shell", no replay |
| 9, 10 | Unchanged; Carbon terminal background #101213, husk ANSI | Unit live switch; native before/after fidelity |
| 20 | Carbon sidebar surface | Native tree in fixture |
| 23 | Monaco `glyph-carbon` theme | Unit alignment; native editor capture |
| 46, 47 | Ask Glyph copy (composer, detached window, Welcome); behaviour untouched | Unit Welcome; native composer "needs setup" |
| 63, 64 | Carbon option and preset; Ask Glyph section | Unit picker/preset; native Settings reached; select popup manual check open |
| 65 | Geist interface font in Carbon; terminal typography independent | Unit tokens, shell CSS guard |
| 66 | Crash reporting forced off in dev profile only | Unit consent |
| 68 | Dev build never checks or installs updates; production updater unchanged | Unit; fixtures pass; signed upgrade still open |

Innovations: none integrated beyond Carbon (I8 partially: Carbon as a reversible appearance choice with the terminal intact). I1–I7 and I9 remain at their Phase 05 status.

## Phase 06B continuity · 2026-12-22

Experience fidelity (see [PHASE06B.md](PHASE06B.md)). Production components were changed structurally, with no controls removed. Native evidence comes from the macOS debug sandbox only; no row is closed. The command map is now 131: the original 128 are unchanged, plus three debug-only `dev_profile` commands mapped to rows 11, 37 and 66, which refuse outside a debug sandbox.

| ID | Phase 06B change | Regression evidence |
|---|---|---|
| 2 | Header crumb, sidebar toggle, Side by side pairing; Settings moved to the rail foot; CORE responsive sidebar yield; workspace identity | Unit AppHeader, SidebarRail, sidebarYield · native widths 900–1600 |
| 3 | Palette geometry; "Toggle focus mode" command | Native palette → Focus/Restore |
| 5 | Tab row 42 px, CORE active state, "+" beside tabs, pane count; ⌘1–9 from Monaco | Unit TabBar, shortcutScope · native editor ⌘1 |
| 6 | Pane actions (Split, Switch pane, Focus/Restore, outline); Focus mode restores sidebar and maximize exactly | Unit focusMode · native recording |
| 8 | Unchanged | Native relaunch: split restored, fresh shells, no replay |
| 11, 37 | Sandbox clipboard and Keychain namespace (dev builds only) | Unit devProfile, dev_profile Rust · production bundle has no sandbox code |
| 20 | Explorer header and rows per CORE | Native captures |
| 46, 47 | Ask Glyph copy; docked composer reports its open state | Unit bubbleStore, AppHeader |
| 63, 64, 66 | User-visible Husk copy → Glyph (bucket A); prompts unchanged (bucket B) | Updated copy tests |

## Phase 07 continuity · 2026-12-22

Experience continuity (see [PHASE07.md](PHASE07.md) and [EXPERIENCE_MATRIX.md](EXPERIENCE_MATRIX.md)). No capability removed; the command map is unchanged (131). AI evidence uses the production Local / OpenAI-compatible provider against a 127.0.0.1 fixture in the sandbox; no row is closed by fixture evidence alone.

| ID | Phase 07 change | Regression evidence |
|---|---|---|
| 3 | Groups follow best match while typing; scopes and Ask AI last; wallpapers below commands | Unit orderPaletteGroups, CommandPalette |
| 23 | Carbon editor selection `#304038` | Unit monacoEnv suite |
| 46 | Composer field and options row per CORE; paired reveal after first paint; Escape stops in flight | Unit appearance, GlyphAskCarbon, composerInput · native recordings |
| 49 | Replies in flight keep the full layout; Carbon code block | Unit FullChatTranscript · native capture |
| 50 | Icon per context kind, labelled remove, sensitive marker | Unit appearance · native capture |
| 51, 53 | Model and assistant selection moved into the field; assistant identity reads Glyph in prompts | Unit ModelSwitcher, agents · native capture |
| 56 | Activity row reports Needs review from pending edits, actions and approvals | Unit askActivity |
| 58, 59 | Ask/Task (Diagnose) mode toggle with one Send; Task card icons | Unit appearance (submit routes) |
| 65 | Shared motion tokens take Glyph timings; reduced motion zeroes both; sidebar arrival | Unit SidebarHost.motion, GlyphAskCarbon · 60 fps recordings |
| 63, 66 | Native errors and the macOS app menu read Glyph | cargo test 216 |
| 2 | Toasts in a mounted polite region, errors as alerts | Unit ToastContainer |

## Phase 08A continuity · 2026-12-22

Settings and Appearance Studio ([PHASE08A.md](PHASE08A.md)). No capability was removed, and every Settings option is preserved. The command map is unchanged: coverage reports 68 rows, 150 references and 131 commands (128 original plus 3 sandbox `dev_profile` commands).

| ID | Phase 08A change | Regression evidence |
|---|---|---|
| Settings (all areas) | CORE shell and controls; grouped, roving navigation; ⌘F search ranked by setting name; Return opens the top result | Unit: SettingsPage, controls, settingsSearch, styles and motion · native captures |
| Appearance | Studio with window preview (`appearancePreview`) and xterm stage (`terminalOptionsFor`); one write on Apply | Unit: AppearanceFile, studio, appearancePreview · native recordings |
| Terminal | Welcome scope, letter spacing, custom padding, cursor colour | Unit: preferences, TerminalWelcome, StudioTerminal, Terminal.savedFixes · native capture after Apply |
| Workspace | Focus never stays in a hidden layer; Settings takes focus when shown or reopened | Unit: WorkspacePanels, SettingsPage |
| 3 | Palette "Open settings" while Settings is active now focuses Settings | Unit: SettingsPage (focus event) · native |


## Phase 08B continuity · 2026-12-23

Approval and security follow-up ([PHASE08B.md](PHASE08B.md)). No capability was removed. The command map adds one native command, `clipboard_signal` (row 29): coverage reports 68 rows, 150 references and 132 commands (128 original + 3 sandbox + 1).

| ID | Phase 08B change | Regression evidence |
|---|---|---|
| Clipboard (29) | Private-marker skip, secret-pattern skip, Saved / This launch / Off, masked review, confirmed clear; nothing deleted by a mode change | Rust clipboard_guard · unit store, listener, ClipboardPrivacySettings |
| Terminal suggestions | Glyph / Off setting; zsh pause unchanged and locked in | Unit useAutocomplete, zshAutosuggestSuppression (real zsh) |
| Ask Glyph dock | Right default for new profiles, saved sides kept; CORE Auto width, Manual, overlay; single instance | Unit chatWidth, preferences, WorkspacePanels · native width captures and recording |
| Explorer | Working set; Add to / Remove from working set | Unit workingSet, WorkingSet, FileExplorer · native capture |
| Terminal outline | Output size, duration, End jump, Save as workflow | Unit scrollNavigation (real xterm), TerminalNavigation · native captures |
| Ask about this pane | Pane menu and palette; attach for review only | Unit TerminalPaneHeader, bubbleStore, composer · native capture |
| Continuation | Editor tabs reopen per workspace (paths only) | Unit editorContinuation · native relaunch capture |

## Phase 08B completion continuity · 2026-12-23

Autonomous completion of 08B ([PHASE08B.md](PHASE08B.md)). No capability was removed and no storage contract, bundle ID or credential identifier changed. New native commands: the clipboard vault (`clipboard_vault_status/read/write/clear`, row 29) and Connections detection (`connection_cli_info`, `connection_github_accounts`, `connection_git_identity`, row 52). Coverage reports 68 rows, 150 references and 139 commands.

| ID | Phase 08B change | Regression evidence |
|---|---|---|
| Clipboard (29) | Encrypted vault with keychain key; verified migration from plaintext; fail closed; Clear confirms on every surface | Rust clipboard_vault · unit store, clearConfirm, ClipboardPanel · native sandbox migration and decrypt check (`clipboard/`) |
| Conversations | Scope per conversation (pane, tab, workspace, standalone); provider and model per conversation; restored sessions derive scope | Unit conversationScope, conversationModel, sessionStore, ModelSwitcher · native `completion/17`–`19` |
| Connections (52) | Detection-only status for agents, providers, GitHub accounts and Git identity; no auto install or sign-in | Rust connections · unit connectionModel, ConnectionsFile · native `completion/03`–`05` |
| Detached Ask Glyph | Scope, model, task, review handoff; main window owns requests | Unit ChatWindow, useChatWindow · native `completion/14`, `15` |
| Task Mode | CORE card, step from stage evidence, no percentage | Unit composer design tests · native `completion/13` and recording |
| Approvals elsewhere | Cross-conversation list and navigation | Unit NeedsReviewIndicator, pendingTerminalRuns |
| Context review | Recipient, attached vs always included, withheld output | Unit ContextInspector · native `completion/10` |
| Context inspector | Pane, shown conversation, cached Project Lens reading | Unit ContextPanel, WorkspacePanels · native `completion/08` |
| Working set | Notes and this folder's conversations | Unit workingSet, WorkingSet · native `completion/00`, `11` |
| Project Lens and starters | Discovery and compact states; evidence-backed starters that never send | Unit ProjectLensSurface, projectLensSummary, conversationStarters · native `completion/01`, `09`, `12` |
