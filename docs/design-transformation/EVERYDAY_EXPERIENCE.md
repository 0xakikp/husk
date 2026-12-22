# Everyday Experience and Developer Productivity

Status: requirements recorded during Phase 08A (22 December 2026). Nothing here is implemented beyond the fixes in [PHASE08A.md](PHASE08A.md).

**Principle: enhance before reinventing.** Glyph already has most of these capabilities. Each entry starts from the existing implementation found in the code on 22 December 2026 (a read-only inventory with file references, checked by spot reads). No duplicate systems, and no silent removal of existing behaviour. Phase 09 re-audits every row in depth before any work starts.

Command center and Ctrl+R details: [COMMAND_CENTER.md](COMMAND_CENTER.md). Shell and prompt details: [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md).

## Beautiful Logs (flagship; existing production feature)

This is the existing feature to preserve, refine and deepen. It is not a new log viewer.

### Today

- **Entry points:**
  - the palette command "Open beautiful logs" (`App.tsx`, `open-live-logs`);
  - the pane header menu, the terminal context menu and the bottom bar;
  - per-terminal routing (`registry.ts`, `registerTerminalLogsOpener`).
- **Rendering:** in the workspace dock as a Logs tab (`WorkspacePanels.tsx`), for one terminal leaf at a time.
- **Data:**
  - a snapshot of the last 600 lines, then live output, from that terminal's PTY stream (`TerminalLogs.tsx`, `subscribeTerminalOutput`);
  - `TerminalLogBuffer` (`logBuffer.ts`) strips ANSI, OSC and control sequences and splits lines;
  - severity comes from keyword regexes;
  - timestamps are arrival time, not parsed from the text;
  - limits: 2,000 lines, 256 KB, 8 KB per line, batched every 80 ms, with a "limited preview" label.
- **Views:**
  - a live list (time, level, message) with all/info/warn/error filters, follow (auto-off on scroll-up) and pause (drops output while paused);
  - **Explore** (`outputExplore.ts`, `OutputExplorePanel.tsx`): Text, Table and Chart over a frozen snapshot of CSV, TSV or flat JSON, with links back to source lines.
- **AI (Highlights):** `logHighlights.ts`, `LogHighlightsPanel.tsx`.
  - Shown only when AI is enabled.
  - The user selects rows or uses the visible rows; this freezes at most 120 lines or 16 KB.
  - The user reviews them, then explicitly asks for analysis.
  - At most 5 findings, each citing line ids that are checked against the snapshot. Any mismatch fails closed.
  - Secret scanning blocks the request (`screenAssist.ts`).
- **Tests:** TerminalLogs, logBuffer, logHighlights, outputExplore and OutputExplorePanel (34 tests).
- **Separate viewers** that share nothing with it:
  - Kubernetes pod logs (`PodDetailPanel.tsx`: polling tail with its own search);
  - Jobs (`JobsDialog.tsx`, `<pre>` with `logTail.ts`);
  - Docker runs `docker logs -f` in a terminal.

### Refine (exists, but needs work)

- **Visual design.** CORE design: severity colours, typography, density and row rhythm.
- **Styles.** Move them out of `App.css` into the component.
- **Pause:**
  - Queue a bounded backlog instead of dropping output.
  - Show "N new events" when not following.
  - The header must not say LIVE while paused.
- **Filters:**
  - Keyboard access and `aria-pressed`.
  - Add an "output" level filter.
- **Rendering.** Virtualise rows and stop copying the whole buffer on every batch.

### Missing (genuinely new)

- **Search:** text and regex search with highlighted matches and next/previous navigation.
- **Structure:**
  - JSON and logfmt line parsing with expandable fields;
  - parsed timestamps, with arrival time kept and labelled;
  - stack-trace folding;
  - repeated-event and exception grouping;
  - error-burst detection;
  - observed facts kept separate from inferred relations.
- **Sources:** source-aware views that bring Kubernetes, jobs and Docker logs into this surface instead of separate viewers. Respect remote and infrastructure permissions. Never imply cross-host ordering when clocks may differ.
- **Ask Glyph:**
  - hand the reviewed selection to the composer, and explain a single line;
  - investigate a time range;
  - draft incident and RCA summaries that cite line evidence;
  - label confirmed findings, hypotheses and missing information;
  - find related saved fixes.
- **Continuity:** copy and export (raw, filtered, summary); Save to Vault; bookmarks, annotations and saved filters; links to the originating command block.
- **Keyboard:** row focus, `/` to search, j/k movement, and shortcut discoverability.

### Constraints

- Never alter or discard raw output silently.
- Never stream whole logs to a provider.
- Context review, secret detection and approval stay in force.
- Log processing must not degrade terminal responsiveness: bounded memory and backpressure.
- The logs are the experience, so no dashboard of charts and cards.

### Phases

- **08C:** visual consolidation and keyboard work.
- **09:** performance and privacy audit, and the viewer consolidation plan.
- **10A:** search and structure.
- **10D:** sources and the investigation workflow.
- **11:** real troubleshooting scenarios.
- **12:** Astra audit.

### Acceptance

- A 100k-line stream stays responsive, with the terminal unaffected (measured).
- Every AI claim links to real lines.
- Raw output can always be recovered.

## Capability matrix

Columns follow the operator's list:
- **Exists:** the existing implementation.
- **Limits:** current limitations.
- **Reuse:** architecture to build on.
- **Improve:** the proposed improvement.
- **Safety and performance:** security and performance requirements.
- **Phase:** where the work lands.
- **Accept:** the acceptance criteria.

Visual requirements for every row: the CORE language, keyboard-first operation, reduced motion, and verification by native recording. Dependencies are noted where they exist.

| Capability | Exists | Limits | Reuse | Improve | Safety and performance | Phase | Accept |
|---|---|---|---|---|---|---|---|
| ⌘K command center | `src/command-palette/` (scopes, frequency and recency, confirmations) | No logs or timeline sources; Logs is a single command | Sources, scopes, history, confirmation | Context-aware ranking, more sources, clearer separation of navigate, retrieve and execute | Approvals unchanged; ranking runs locally | 08C, 10A | See COMMAND_CENTER |
| Ctrl+R history | `TerminalHistory.tsx`, `historySearch.ts`, `shellHistory.ts` | No cwd or exit code per row; session buffer is memory-only | Lifecycle capture (`commandOutputCapture`) | Status, cwd, workspace and session filters; saved commands | Insert for review, never run; honour exclusions | 09, 10A | See COMMAND_CENTER |
| Command blocks | OSC 133 markers, `promptTracker`, `commandOutputCapture`, `scrollNavigation` (command list and peek) | No visual blocks or per-block actions | xterm markers and decorations; existing capture | Optional block chrome: copy, rerun with review, Explain, save, collapse, link to Logs | Raw rendering and TUIs untouched; observed events only | 10A | Off by default; no change to ANSI or TUI output |
| Suggestions | `useAutocomplete` + `AutocompleteBar` (history dropdown); workflow suggestions from the timeline | zsh-autosuggestions is paused inside Glyph sessions only (`zshrc.zsh`), on purpose: the native dropdown replaces it and the pause fixed phantom paste (3104f81). Dotfiles are never edited. Settings → Terminal → Suggestions (08B) turns the native dropdown off | Existing dropdown and timeline | Local-first contextual suggestions; AI suggestions labelled and opt-in | No per-keystroke provider calls; never auto-run. Keep the pause. A shell-native mode is allowed only after the phantom-paste issue is fixed and regression-tested (08B tests cover customised and clean shells). | 09, 10A | Works offline; user plugins honoured |
| Workspace snapshots | `useTerminalTabs` session (tabs, splits, cwd, pins), `scrollbackPersistence` (restored output is marked), `workspace/store` | No named snapshots; dock and Logs state not restored | The same persistence | Named layouts and snapshots including dock, editor and conversation state | Never replay commands or auto-reconnect sensitive infrastructure | 10A | Restore is faithful and visibly non-replaying |
| Activity center | Jobs (`jobs.rs`), TaskStrip (`taskStore`), timeline (SQLite), workflow `runStatus`, Failure and Port strips | Separate stores and surfaces | All of them, as sources | One activity view with navigation, cancel and completion | Observed status only, no invented percentages | 08C (design), 10D | Every row traces to a real source |
| Smart paste | ⌘V and menu paste write straight to the PTY (`registry.ts`) | No review of multi-line, control-character or consequential paste | Environment warnings, approval patterns | Review only for multi-line or suspicious paste; ordinary paste unchanged | Never auto-execute AI or external content; preference to turn it off | 10A | Single-line paste behaves exactly as today |
| Contextual selection | `TerminalSelectionActions` (explain, review, save to Vault, workflow, command) | No link providers (paths, URLs, hashes, IPs, resources) | Selection actions, `HuskContextMenu` | Detection by type, with identity checked against real context | Never execute, change infrastructure or send to AI without review | 10A | Each detector is tested against false positives |
| Terminal search | xterm SearchAddon find box | No regex or case options, no counts | The addon | Regex, case and whole-word options, match count, history | n/a | 08C | Count matches the visible buffer |
| Split panes | `terminalPanes.tsx` (split, move, maximize, move to tab) | Not assessed in depth | Same | Audit and polish | n/a | 08C, 09 | No regression in the pane tests |
| Tab pinning and grouping | Pins and colours (`useTerminalTabs`, `TabBar`) | No named or collapsible groups | Same | Groups | n/a | 08C | Persisted across restart |
| File Quick Look | Not found | Missing | Editor and preview | Space-to-peek from the explorer | Read-only | 10A | — |
| Clipboard | `src/clipboard/` (200-item history in localStorage, panel, `clip:` scope) | **No secret filtering found: secrets copied may be stored in plain localStorage** | `scanForSecrets` from screenAssist | Exclude or mask secrets; retention setting | Privacy fix, Phase 09 priority | 09 | No detected secret persists |
| Git diff navigation | `GitDiffView`, `DiffDialog` (hunk staging) | No next/previous hunk keys | Same | Keyboard hunk navigation | n/a | 08C, 10B | — |
| SSH profiles | `ConnectionDialog`, `~/.ssh/config` host list | No `Include` support | Same | Include support, profile polish | Credentials stay in the Vault boundary | 09, 10D | — |
| Notifications | Web `Notification` for commands over 30 s while unfocused | No settings, no failure-specific alerts, no click-to-focus | Same | Native notifications with preferences | n/a | 08C | — |
| Context menus | `HuskContextMenu` (about 12 surfaces); the terminal has its own `ectx` menu | Two implementations | `HuskContextMenu` | Consolidate on one menu | n/a | 08C | Same items, one component |
| Local previews | `PreviewDialog`, `PortsView`, `PortDetectedStrip` | Minimal preview; detected port not linked to it | Same | Port → preview flow | Local only | 10D | — |
| Shortcut discovery | `ShortcutsDialog` (21 static entries) | Not generated from real bindings; Logs, search and split missing | Shortcut handlers | Searchable list generated from bindings; configurable | n/a | 08C, 09 | Every binding is listed |
| Environment indicators | `EnvironmentWarningStrip`, `envSignals` (per command) | No persistent badge | Same signals | Persistent tab or pane badge for protected contexts | Observed signals only | 08C | — |
| Quick capture to Vault | `notes/terminalCapture`, `aiCapture`, capture menu | No capture from Logs or Highlights | Same | Capture from Logs and findings | Review before saving | 10A | — |

## Phase mapping

| Phase | Scope |
| --- | --- |
| 08C | Application-wide visual refinement; Beautiful Logs design consolidation; keyboard experience; polish of existing features (search, tabs, menus, notifications, shortcut list). |
| 09 | Audit of every row above, architecture, shell compatibility (the intentional, session-scoped autosuggestion pause), log performance, privacy (clipboard secrets), shortcut conflicts. |
| 10A | Command intelligence, history, blocks, suggestions, contextual selection, snapshots, Quick Look. |
| 10B | Code review, change management, investigation continuity. |
| 10D | Build, deploy and infrastructure flows; multi-source log investigation; activity center. |
| 11 | Real application-development and infrastructure-troubleshooting scenarios. |
| 12 | The Astra audit covers all of the above and the whole transformation. |
