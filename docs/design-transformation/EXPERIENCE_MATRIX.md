# Glyph · visual, interaction and motion continuity matrix

Phase 07 deliverable. This matrix complements the functional ledger ([PHASE05_TRACKER.md](PHASE05_TRACKER.md)). The functional ledger asks whether a capability still works. This one asks whether the **experience** shown in the approved references is present in the real app. Nothing is discarded because the functional ledger lacks it.

**References.** The CORE prototypes are the visual and interaction reference:

| Key | Prototype | Source |
|---|---|---|
| **N** | Native CORE study (04C / Phase 05) | `design/native/{main.tsx,chat.tsx,terminal.tsx,style.css}` |
| **B** | Browser CORE (04B) | `design/core/{core.css,workspace.js,surfaces.js,controls.js}` |
| **L** | Lab concepts A/B/C (Phase 04) | `design/lab/{lab.css,lab.js}` |
| **F** | Brand motion | `design/review/branding-02/render.cjs`, `design/glyph/motion` |

Media lives in `design/review/{transformation,phase05}`. Docs are cited as `CORE.md`, `NATIVE.md`, `PHASE05.md` and `REVIEW.md`.

**Status values.** One of:

- **Implemented**: present in production with evidence.
- **Partial**: present, with listed gaps.
- **Missing**: not present yet.
- **Deferred**: intentionally later, with the phase named.
- **Awaiting approval**: needs an operator decision.

"Simulated" describes the prototype. Production must stay real (PHASE05: "Only animate activity during a real request").

**Verification methods.**

| Code | Method |
|---|---|
| U | Unit or CSS-contract test |
| C | Window-id still capture in the sandbox |
| R | Continuous 60 fps window recording (`sb.sh record`, ScreenCaptureKit, timing report) |
| M | Manual native review by the operator |
| A | Accessibility check |

## Motion system (global)

| ID | Experience | Reference | Intended | Production before 07 | Gap | Prototype | Integration | Phase | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| M1 | Shared timing tokens | PHASE05.md:20; `src/styles/glyph.css` | press 90 ms, state 160 ms, panel 220 ms, arrival 420 ms; ease `cubic-bezier(.18,.84,.2,1)` | Two systems. `motion.css` uses 100/160/120 ms with ease (.2,.8,.2,1); glyph tokens are used only by the Carbon shell. About 40 hard-coded durations in App.css, AppHeader, TabBar, rail and navigation | One vocabulary | Real CSS | Carbon maps `--motion-*` onto glyph values and adds `--motion-panel` and `--motion-arrival`. New code uses tokens only. Hard-coded durations are migrated surface by surface | 07 tokens, 08 surfaces | U | Implemented: `--motion-*` take Glyph timings under Glyph (6404fc0) |
| M2 | Reduced motion and app motion preference | N style.css:801; glyph.css:36; motion.css | Zero nonessential motion. Static marks. Text stays authoritative | Both the OS setting and `data-motion="off"` zero CSS motion. Glyph tokens honor only the OS setting | Glyph tokens ignore the app preference (covered by the global !important rule) | Real | The activity mark and new keyframes respect both | 07 | U, A | Implemented: both token sets zeroed (0.01 ms) for OS and app preference; guard tests |
| M3 | No terminal animation | PHASE05.md:20; FIDELITY.md | Terminal text, grid and PTY are never animated or resized by motion | Held | — | Real | Guard tests on Carbon CSS (existing), composer panel dimensions (existing) | — | U | Implemented |
| M4 | Surface enter | N `enter` 7 px/.4 opacity 0.22 s; B `move()` WAAPI 240 ms | Panels, dialogs and sidebar views arrive with a short offset | Generic `husk-surface-in` 4 px/160 ms; Carbon sidebar `glyph-enter` | Dialogs and sheets still mix tw-animate and legacy keyframes | Real | Carbon dialog, popover and sheet use `glyph-enter` at panel timing | 07–08 | R | Partial: Ask chips, activity row, empty state and dock use Glyph enter; dialogs still generic |
| M5 | Split reveal | N `reveal` clip 0.26 s; B 270 ms | New pane grows from its edge | Carbon `glyph-reveal` 220 ms | — | Real PTY | Done in 06B | — | R | Implemented |
| M6 | Sidebar show/hide | B FLIP (controls.js:6-16) 240 ms; N `unfold` translateX(16px) 220 ms | Main area settles, sidebar reveals by clip | **Hard cut**: a 60 fps recording shows the sidebar vanish in one frame (Phase 07 R evidence) | No transition | Real | Animate only the sidebar's paint (clip and offset), never the terminal's width. The terminal re-fits once at the end, not per frame | 07 | R | Implemented: compositor-only arrival, one refit; hide stays immediate by design (cc24275, `frames/sidebar-show-frames-91-99.png`) |
| M7 | Brand arrival | N `glyph-arrive` 420 ms once; F startup | One-load wordmark arrival, no wait | None | Arrival motion | Real | Header lockup arrives once per window load. Skipped when motion is off | 07 | R | Missing: deferred to Phase 08 with Studio motion preview |
| M8 | Hover, press and focus feedback | N buttons .12 s, active translateY(1px); glyph focus 2 px ring | Immediate, restrained | Three focus treatments (tailwind box-shadow, glyph outline, composer 1 px outline) | One focus language | Real | Carbon: one 2 px accent ring. Press via `--glyph-press` | 07–08 | A, C | Missing: three focus treatments remain; unify in Phase 08 settings/controls pass |

## Shell and navigation

| ID | Experience | Reference | Intended | Production | Gap | Prototype | Integration | Phase | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| S1 | Header composition | N main.tsx:244-274 | Lockup, sidebar toggle, crumb, Jump to, Ask Glyph, Side by side | 06B | — | Real | — | 06B | C | Implemented |
| S2 | Rail with foot Settings | N main.tsx:276-311 | 35×36 icons, selected accent | 06B | Selected state uses the shell tint, not N's `#304038` wash | Real | — | 06B | C | Implemented |
| S3 | Workspace identity | N 314-320 | 35×38 tile, name, location | 06B | No project chooser (B identity opens a chooser) | Real | Chooser after Home merge | 08 | C | Partial |
| S4 | Sidebar view swap | N aside `enter`; B per-view sidebar | Sidebar content changes; rail and identity stay | Carbon `glyph-enter` on panels | Conversations list in sidebar when chat is full (N 321-335) | Real | Conversations view for full Ask Glyph | 07 | C, R | Partial |
| S5 | Responsive priority | N main.tsx:89-94 | Drop detail before compressing the terminal | 06B yield <1120 split | Inspector ≥1080 and paired ≥1280 rules | Real | With I4 inspector | 07 | C | Partial |
| S6 | Focus / Restore | N solo; B zen | Hide sidebar, solo pane, Restore | 06B | Transition (see M6) | Real | — | 06B | R | Implemented (motion via M6) |
| S7 | Escape semantics | N main.tsx:187-192 | Esc returns to the terminal from chat, editor, Focus and inspector | Esc closes the composer and the palette | Esc from Focus and editor | Real | Audit with keyboard pass | 07 | U, A | Partial |
| S8 | Status bar | N footer 12 px | Real state only | 06B | — | Real | — | 06B | C | Implemented |

## Terminal, panes and session

| ID | Experience | Reference | Intended | Production | Gap | Prototype | Integration | Phase | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| T1 | Terminal DNA | FIDELITY.md | Production terminal options, prompt, cursor | Held | — | Real | — | — | U | Implemented |
| T2 | Tabs | N 279-311 | 42 px row, accent cap | 06B | — | Real | — | 06B | C | Implemented |
| T3 | Pane focus identity | N 332-341 | Tint plus 2 px accent and "focused" | 06B | — | Real | — | 06B | C | Implemented |
| T4 | Split divider | N 2 px well gap | Quiet seam | 5 px gutter, 1 px masked seam | Visual weight | Real | Carbon seam per N | 07 | C | Missing: carried to Phase 08 (no change this phase) |
| T5 | Session outline (I2) | N terminal.tsx:47-88, main.tsx:513-568 | Real OSC 133 markers: last 6 of 40, "Run n · Exit x", jump and focus, mark prompt | Timeline view on the sidebar (06B outline button) | Command-anchored outline over retained scrollback | **Real** OSC in N | Pane-scoped outline from the production registry's markers | 07 | U, R | Missing: functional roadmap (PHASE07.md §Roadmap) |
| T6 | Ask about pane (I5) | B workspace.js:153, controls.js:105 | Pane context strip, "Ask about pane →" seeds one frozen chip (host, cwd, range) | Composer "attach this terminal" and run picker | Pane-originated entry, frozen chip | Simulated | Chip from the selected pane's real output, rejected when stale | 07 | U, R | Missing: functional roadmap |
| T7 | Welcome banner behavior | — | Quiet workspace | Banner on the first pane per window by default; scope preference | — | Real | `terminalWelcomeScope`: first pane / every pane / off; existing profiles keep their behaviour through migration | 08A | U, C | Done (08A) |
| T8 | Resume miniature (I1) | B surfaces.js:16-28 | Home resume of a split miniature | No Home in this worktree (parent's uncommitted Home work) | Whole surface | Simulated | After the parent Home merge review | 08 | — | Deferred (dependency) |

## Explorer, working set and editor

| ID | Experience | Reference | Intended | Production | Gap | Prototype | Integration | Phase | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| E1 | Explorer rows | N 246-268 | 31 px rows, indent 15 px | 06B | Arrow Left/Right expand/collapse missing (keyboard) | Real | Tree keyboard | 07 | U, A | Partial: unchanged this phase |
| E2 | File-type iconography | N TS / M↓ / ❯ badges (#93bdda 10 px 600) | Quiet typographic type badges | Six generic outline icons in Carbon | Type legibility | Fixture | Carbon type badge from the extension, falling back to the outline icon | 07 | U, C | Missing: carried to Phase 08 |
| E3 | Working set | N 390-405 "Working set" | Pinned current work (notes, reviews) under the tree | Working set section under the explorer (08B): pinned (file bookmarks), open tabs, palette recents and git-changed files for the workspace | Notes and conversations not yet included | Real | **Genuine capability**: user-pinned files, notes and conversations per workspace, persisted locally, keyboard reachable | 08B | U, C | Done (08B): files, plus pinned/recent notes (labelled; notes are global) and this folder's conversations (217bfb0). Verified natively (`phase08b/completion/00`, `11`); conversations open through the docked composer (647fac3) |
| E4 | Editor theme | N in-memory editor | Carbon selection | Monaco Carbon uses VS Code blue selection | Selection colour | Real Monaco | Carbon selection `#304038` | 07 | U | Implemented: Carbon selection #304038 (6eed708) |

## Command palette

| ID | Experience | Reference | Intended | Production | Gap | Prototype | Integration | Phase | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| P1 | Palette geometry | N 721-742 | 560, radius 14, 16 px input, 38 px rows | 06B | Selected row ↵ affordance | Real | — | 06B | C | Partial |
| P2 | Context-aware ranking | B grouped, multi-term AND | Best matches first; commands not buried | Fixed group order puts Wallpaper (position 12) above commands; rank only within groups | Ordering | Real | Order groups by best rank, weak fuzzy matches demoted, wallpapers only for explicit intent | 07 | U, C | Implemented: groups follow best match, scopes last, wallpapers below commands (6eed708) |

## Ask Glyph

| ID | Experience | Reference | Intended | Production before 07 | Gap | Prototype | Integration | Phase | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| A1 | Composer material and geometry | N 535-543 `.compose` #202425, radius 15/15/15/4, padding 10/12; B 138-146 | One quiet field, no nested cards | `.wb-composer` bordered card plus head band plus toolbar plus separate footer; mono 9 px chips | Hierarchy, density, material | Simulated chat, real CSS | Carbon composer: single field with chips, text and one control row | 07 | C, U | Implemented under Carbon (c0b88dd) |
| A2 | Focus activation | N focus ring `inset 0 0 0 1px #819b8e` .18 s; height 51→76 on focus | Field wakes on focus | Border colour change | Ring, expansion | Real CSS | Focus ring plus min-height expansion | 07 | R | Implemented in CSS; focused state not capturable while the focus guard keeps the window non-key |
| A3 | Fluid growth while typing | Requested in the Phase 07 brief. No prototype autosizes (N and B fixed heights) | Natural multiline growth to a cap | Autosizes instantly (`useComposerInputSize`) | Motion | — | Height transition at `--glyph-change`, measured without jump. Never moves the terminal | 07 | R | Implemented: height animates from the previous height; instant with motion off |
| A4 | Empty → populated | N, B: whole-surface reveal only | Calm first message | "✧ What are you working on?" mono; panel height jumps auto→280 px | Visual, motion | — | Glyph mark empty state; first message enters stationary (no layout slide) | 07 | R | Partial: Glyph mark empty state and entry motion; Project Lens card still a nested card |
| A5 | Context chips | N 544-559 12 px, min-height 26, `× ` remove with label | Removable, readable chips | Emoji icons, 9 px mono, × without label | Icons, size, labels | Simulated | Icon per kind, 12 px, labelled remove, enter motion | 07 | U, C | Implemented: icon per kind, 12 px, labelled remove |
| A6 | Context entry | N/B `＋ Context` | One entry for adding context | Attach icon plus "Context · N" plus "Context & access" | Consolidation | Simulated | `Context` control showing count and budget; attach file / command output / inspect stay reachable | 07 | U | Partial: attach plus Context · N retained (both real paths) |
| A7 | Agent and model selection | N 237-249 inline selects in the field; L popover | In-field, compact | Footer outside the field (agent menu ✓, ModelSwitcher) | Placement | Simulated | Move into the field's control row; keep ModelSwitcher behaviour | 07 | U, C | Done (08B): per-conversation provider and model with review before switching mid-conversation (235e3be); detached parity (0de9e79). Picker verified natively and fixed to stay inside the panel (82e4e70, ba82c75). Switch review is unit-tested only |
| A8 | Mode Ask/Task | N `aria-pressed` toggle; B Mode select | Explicit mode, one Send | `◆ Task` button that sends immediately; `▶ Diagnose` for SSH | Mode model | Simulated | Mode toggle (Ask/Task, Diagnose on SSH). Send runs the mode's real action | 07 | U | Implemented: Ask/Task (Diagnose over SSH) toggle with one Send |
| A9 | Send → Stop | N text swap; accent Send | Clear primary | "↑" glyph, destructive Stop | Label, material | Simulated | "Send" with arrow; Stop neutral with icon; colour transition only | 07 | U, R | Implemented: Send/Start/Diagnose label, neutral Stop, Escape stops in flight |
| A10 | Streaming presentation | N 62 ms stream, Fold states | Text appears; mark reads/streams | Three dots "thinking"; status strings set but **never rendered** | Activity display | Simulated | Activity row (role=status) with Glyph mark and real lifecycle label | 07 | U, R | Implemented: activity row from real lifecycle; replies stay full layout from first token (`recordings/ask-fixture-send.mp4`) |
| A11 | Signature activity mark | N `glyph-step` 0.84/0.62 s, delays .09/.18, review amber; F | Mark animates only for real states | Generic dots, blob, ping | Notation | Simulated | `GlyphActivity` driven by `askActivity()` (busy, streaming text, running tool, pending reviews) | 07 | U, R | Implemented: GlyphActivity, verified frame by frame (`frames/activity-mark-streaming-frames.png`) |
| A12 | Reading typography | N 449-470 15/1.64, YOU label, author line | Editorial transcript | Compact mono meta, emoji actions ⧉ ✎ ↻ ✓ | Typography, icons | Simulated | Message blocks per N; Hugeicons actions | 07 | C | Partial: plain question, author line, icons; agent label still the agent id |
| A13 | Approvals in conversation | N progress row and review dialog; B review labels | Review without losing place (I6) | Inline pending-run strips (⚠️ emoji, amber 10 px), PendingEditsReview, Needs-you popover | Visual hierarchy | Simulated | Carbon approval cards, icons, Needs-you as entry in activity row | 07 | U, C | Partial (08B): approvals waiting in other conversations are listed and navigable (c5256ca), unit-tested only; the fixture emits no tool calls, so not driven natively. Inline strip visuals left for 08C |
| A14 | Task Mode | N stages in status text | Calm stage progress | Uppercase mono card with glyph stage icons | Visual | Simulated | Carbon task card, icons | 07 | C | Done (08B): CORE card with a stepper from real stage evidence, no percentage (63e9cd4, 8a4c8a9, a46f6d7). Verified natively against the fixture (`completion/13`, `recordings/task-mode-fixture.mov`) |
| A15 | Scroll anchoring | N pins while streaming | Follow latest, respect reading | Already respects scroll-away (40 px) with "Latest response ↓" — **better than prototypes** | Visual of button | — | Restyle only | 07 | U | Implemented (unchanged) |
| A16 | Draft preservation | N per-thread drafts | Survives navigation | Session-store drafts | — | — | Keep | — | U | Implemented |
| A17 | Side by side | N 412-419 clamp(410,39vw,680), #151819, reveal .24 s | Paired reading column | Docked composer, **right by default** for new profiles (08B); saved sides kept; one instance for both sides | Material parity with CORE composer | Real | Carbon dock geometry for left and right; respects preference | 08B | C, R | Done for width: Auto uses CORE's clamp and gives way to the terminal minimum; becomes a full-width overlay when space is too narrow; Manual after a drag, double-click returns to Auto. Verified at 1280/1000/1680/760. Changing side with a draft in place is unit-tested only |
| A18 | Detached Ask Glyph | L view 13 only | Same language in its own window | ChatWindow (closest to CORE) | Composer parity | Simulated | Shared composer styling | 07 | C | Done (08B): scope, model menu, task line and review handoff (0de9e79). Verified natively (`completion/14`, `15`); docking back preserves task and attachments |
| A19 | Conversation navigation | N sidebar Conversations | Thread list beside full chat | Session picker in header; AiTabPanel list | Placement | Simulated | Restyle list; sidebar placement with S4 | 07–08 | C | Done (08B): conversations grouped by scope (This pane, This tab, This workspace, Standalone, Elsewhere) with New pane chat (9ce5c56); menu type fixed after the native check (25a6664). Verified natively (`completion/19`) |
| A20 | Keyboard and IME | N ⌘Enter with `isComposing` | IME-safe send, focus returns | `composerKeyAction` IME-safe; focus restored with 40–80 ms timers | Timer-based focus | — | Keep; replace timers with rAF where touched | 07 | U, A | Implemented: IME-safe; focus timers unchanged |
| A21 | Context review before sending | N review dialog | What leaves the device, before it leaves | Translucent mono list of attachments | Visual, content | Real | Recipient, "Attached by you" / "Always included", flagged items, withheld output | 08B | C, U | Done (08B): 7ff4927; made opaque and readable after the native check (99fffce). Verified natively (`completion/10`) |
| A22 | Project Lens | N project summary | Discovery while empty; compact once a conversation starts | Bordered three-column mono card | Visual | Real | Editorial discovery state and an expandable compact line linking to the Context inspector; local reading, no AI until asked | 08B | C, U | Done (08B): 2ab3461. Verified natively (`completion/01`, `11`, `12`). Superseded in part (2027-01-02): the line no longer links to the Context inspector; expanded, it says what a reading covers, and a failed reading shows under it |
| A23 | Conversation starters | — | Suggestions only from observed evidence | Fixed quick actions | Content | Real | At most three: a failed command, uncommitted changes, a test script; fill the input, never send | 08B | U | Done (08B): 0357c10. Verified natively (`completion/09`). Saved prompt templates now show only when no starter applies (4783df0, 08C); they stay available as slash commands |
| A24 | Adaptive Context inspector | N inspector column | Focused pane, conversation and project in one calm place | None (`shell/Inspector.tsx` unused) | Capability | Real | Dock details slot: resource first, otherwise Context; local only | 08B | C, U | Done (08B): ba2ae5d, 2343514, 647fac3, 8a4c8a9. Verified natively (`completion/08`, `15`). 08C: the dock now opens at 34% / max 300 px (409fe42), verified (`phase08c/23-context-dock-after`). Superseded (2027-01-02): removed. The pane is in the status bar and Session Outline, the conversation in Ask Glyph, the project in the Project Lens line (A22) |

## Settings and Appearance

| ID | Experience | Reference | Intended | Production | Gap | Prototype | Integration | Phase | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| X1 | Settings redesign | B studio (surfaces.js:99-133); Phase 07 brief §3 | Premium CORE settings | CORE settings shell: grouped roving navigation, ranked search, switches, segmented controls and sliders; every option kept | Visual review pending | Simulated | [PHASE08A.md](PHASE08A.md) | 08A | U, C | Done (08A); awaiting visual review |
| X2 | Appearance Studio | B studio live sample, presets, "Preview motion"; N Geist/Inter and density | Live, reversible previews | Studio: whole-window preview plus a real xterm stage; Apply, Cancel and Reset; nothing persists before Apply | Panel transparency previews on the page, not the stage | Simulated | [PHASE08A.md](PHASE08A.md) | 08A | U, C, R | Done (08A); awaiting visual review |
| X3 | Connections | Phase 08B brief "Unified Connections" | One local place for agents, providers, services and tools; no Glyph account | Scattered across AI and Integrations | Capability | Real | Settings → AI → Connections: detected status only, no auto-install or sign-in, GitHub accounts on request, Git identity per workspace | 08B | U, S | Done (08B): 9a66c0e. Verified natively in the sandbox (`completion/03`–`05`) |

## Application-wide surfaces

Every surface not listed above still carries legacy HUSK styling with remapped colours only. Sources:

- Tailwind arbitrary sizes, from 7 px to 18 px;
- emoji or text-glyph icons;
- SparklesIcon in 8 places;
- hard-coded durations and colours;
- broken `hsl(var(--primary))` glows in NextStepStrip and TaskStrip.

| Surface | Main files | Notable legacy markers | Phase |
|---|---|---|---|
| Terminal strips | `src/terminal/{Failure,NextStep,PortDetected,Task,GitActivity,EnvironmentWarning,SensitiveOutput}Strip.tsx` | Neon dot glows, uppercase tracking labels, Sparkles, no aria-live | 07 (Carbon strip language) |
| Toasts | `src/toast/*`, App.css:3663 | No role=status/aria-live, hard-coded variant colours, no motion | 07 (accessibility) |
| Dialogs | `DialogLayer` (0.3 s scale), `Modal` (tw-animate), DialogHost | Mixed motion | 08 |
| Context menus | `HuskContextMenu`, App.css:1774 | — | 08 |
| Notes/Vault | `src/notes/NotesView.tsx` (52 arbitrary sizes) | Sparkles | 08 |
| Git | `src/git/*` | Good states; bespoke CSS | 08 |
| SSH, SFTP | `src/remotes/*` | Tailwind-heavy SFTP | 08 |
| Kubernetes, Docker | `src/kubernetes/*`, `src/docker/*` | `animate-pulse` skeletons | 08 |
| Workflows, tools hub, timeline | `src/workflows/*`, `src/tools-hub/*`, `src/timeline/*` | Timeline glyph icons | 08 |
| Welcome | `src/welcome/*` | ◉ ›_ ✦ ⚙ marks | 07 |
| Home | Not in this worktree | — | 08 after merge review |

## Status

Rows are updated as work lands. See [PHASE07.md](PHASE07.md) for evidence.
