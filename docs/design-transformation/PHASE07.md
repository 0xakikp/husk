# Phase 07 · experience continuity checkpoint

Status: **checkpoint for review. Stop before Phase 08.** Branch `design/transformation`, local commits only, nothing pushed or published. Production version, bundle identifiers, credential identifiers, storage contracts and the updater are unchanged.

The experience ledger is [EXPERIENCE_MATRIX.md](EXPERIENCE_MATRIX.md). The Settings and Appearance Studio plan is [SETTINGS_PLAN.md](SETTINGS_PLAN.md). The functional ledger ([PHASE05_TRACKER.md](PHASE05_TRACKER.md)) still holds 68 capability groups and 128 mapped commands; coverage reports 131 because of three debug-only `dev_profile` commands from 06B.

## What landed

| Commit | Change |
|---|---|
| 25d86da | User-facing native errors, the macOS app menu and model-facing assistant identity read Glyph. Fences, identifiers, config prefix and shell help for the `husk` command are deliberately unchanged |
| bc203c8 | `.glyph-dev/record`: continuous window-id capture (ScreenCaptureKit, one window, no cursor, never takes focus) writing real presentation timestamps and a timing report |
| 246d3bd | Experience matrix and Settings plan |
| 6404fc0 | One motion system: `--motion-*` take Glyph timings under Glyph; reduced motion and the app preference zero both sets |
| c0b88dd | Ask Glyph transformation (below) |
| f294b25 | Local OpenAI-compatible fixture for evidence (127.0.0.1 only, replies say they are fixtures) |
| 6eed708 | 06B follow-ups: toast live region, palette ranking, Monaco Carbon selection, dead glows removed, welcome tooltip path |
| cc24275 | Sidebar and paired-chat arrival without per-frame terminal refit |
| c223acb | Carbon code-block left rule |
| 4b27781 | Evidence |

### Ask Glyph

- **One field.** Chips, text and a single options row: attach, Context · N, assistant, model, Ask/Task mode, Send/Stop. The separate footer was removed; every control it held still exists and the structure test pins it.
- **Real activity.** `askActivity` derives Reading, Streaming, Working · *tool* and Needs review · *n* from the request lifecycle, the running tool in the reply trace, and this session's pending edits, integration actions and command approvals. The status row is a polite live region. The Glyph mark animates only in those states.
- **Icons.** Hugeicons replace emoji in chips, slash commands, templates, shipped agents, message actions, Task Mode, approval strips, session lists, the model menu and the assist dialog. A user's own agent or template symbol is still shown as they chose it.
- **CORE geometry under Carbon** (`GlyphAskCarbon.css`, every rule scoped to dark Carbon and tested): #151819 column, #202425 field with 15/15/15/4 radius and inset focus ring, 51 → 76 px writing height, 12 px chips, plain question text with YOU label, author line with mark, quieter code blocks, accent Send and neutral Stop.
- **Behaviour.** Input growth animates from its previous height (instant with motion off). Escape stops a request in flight before it closes the dock. A reply in flight keeps the full layout from its first token, so the author line no longer jumps from a raw one-line preview.
- **Mode.** Ask/Task toggle (Diagnose on SSH) with one Send that starts Task Mode or diagnosis when armed.

## Evidence

All captures come from the isolated sandbox profile (`GLYPH_DEV_SANDBOX=1`, synthetic home, sandbox clipboard, separate Keychain prefix) by window id. The AI provider is the production "Local / OpenAI-compatible" provider pointed at the fixture, so the production client, streaming, cancellation and transcript code ran unchanged. No real model, SSH host, cluster or personal window was involved.

| Evidence | Path |
|---|---|
| Paired chat after a failed command, draft, streaming with Stop, complete, Escape cancelled, restored after relaunch | `design/review/phase07/ask/0*.png` |
| Terminal → chat, fixture send, Escape cancel, sidebar hide/show, paired reveal | `design/review/phase07/recordings/*.mp4` with `*.timing.json` |
| Frame sheets from native timestamps | `design/review/phase07/frames/` |
| CORE vs production at 1280×790 and composer detail | `design/review/phase07/compare/` |

The fixture log for the runs recorded: three streamed requests completed (2, 4, 6 messages, 7 tools offered) and one `cancelled by client after 34/60 chunks` when Escape was pressed.

### Animation verification

Recordings are **genuine continuous capture**, not stills stretched into video: frames are written only as ScreenCaptureKit delivers them, with their own timestamps. Measured: median 17.4 ms between frames (≈57 fps), p90 ≤ 18.5 ms, worst 36 ms. Findings from reading individual frames:

- The Glyph mark steps frame by frame while streaming.
- The sidebar arrival brightens across about 8 frames (≈140 ms) while the terminal refits once.
- The paired-chat reveal was **invisible** before cc24275 (panel absent in one frame, complete in the next, `frames/before-fix-paired-open-frames-1-24.png`): mounting the transcript and refitting terminals consumed the animation. It now starts after the first painted frame and is visible (`frames/ask-paired-reveal-frames-22-45.png`).

Limitations: the focus guard returns keyboard focus to the user's editor, so Glyph is never the key window during capture. `:focus-within` states (the field's focus ring and 76 px writing height) and anything gated on window focus cannot be captured this way and need a manual look. Pointer clicks cannot be delivered to the window by pid, so pointer-only paths were not driven.

### Comparison with CORE

`compare/ask-core-vs-production-1280.png` sets the CORE study's Ask view beside production at the same size. Differences that remain: CORE's still is the full conversation view and focused, production is the paired view and unfocused (⌘2 did not switch to the chat tab during capture). The author line reads the agent id ("code") rather than "Glyph · Code". CORE keeps an Idle row visible; production hides the row when idle. CORE labels code "TypeScript"; production shows the fence tag.

## Regressions

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| Vitest | 316 files, 4231 passed, 2 skipped |
| `cargo test` | 216 passed |
| `node design/preflight/coverage.cjs` | 68 rows, 150 references, 131 commands |
| `round02.cjs`, `updater.cjs`, `scripts/updates.test.mjs` | pass |

Signed upgrade testing from an installed HUSK build to a signed Glyph build is still outstanding and needs release credentials; nothing in this phase touched the updater.

## Accessibility findings

| Area | Verified | Not verified |
|---|---|---|
| Live announcements | Toasts in a mounted polite region, errors as alerts (test). Ask activity row is a polite status | VoiceOver reading order of the new options row |
| Keyboard | Escape stops in flight (test, recording). Send, mode toggle and Stop are buttons with labels | Full Tab order by hand: Tab from the composer reached Terminal 1 in one run, so the order from the field into the options row needs a manual check |
| IME | `composerKeyAction` stays IME-safe (existing tests) | Real Japanese/Chinese input in Glyph Dev |
| Reduced motion | Both token sets zero, guard tests | OS setting not toggled (it would change the user's system settings) |
| 200 % zoom | — | Not checked |
| Theme switch | — | Manual Carbon ↔ Graphite switch not driven (pointer-only) |

## Awaiting approval

- **CORE paired width.** CORE uses `clamp(410px, 39vw, 680px)`. Production stores `aiComposerSideWidth` (default 380, range 280–620) and cannot tell a saved width from the default, so applying CORE's width would override a user preference. Options: an `auto` value for the key, or a new default of 410.
- **Welcome scope.** Every new pane / first pane / off needs a new persisted preference key.
- **Working set (E3).** A genuine capability needs a data model (pinned files, notes, conversations per workspace) and storage location.
- **Header shimmer.** `App.css` header shimmer uses `hsl(var(--primary))` and has never rendered. Left as is: fixing it would introduce a shimmer CORE does not have.

## Remaining gaps

From the matrix: detached ChatWindow restyle (A18); Task Mode and approval strip layout (A13, A14); Project Lens nested card (A4); author line wording (A12); brand arrival (M7); one focus treatment (M8); split seam (T4); explorer type badges and arrow keys (E1, E2); Settings and Appearance Studio (X1, X2, Phase 08 per plan); Home is not in this worktree (parent's uncommitted work).

## Roadmap

| Item | Approach | Phase |
|---|---|---|
| Session outline (I2) | Pane-scoped outline from the registry's OSC 133 markers, jump and focus | 08 |
| Ask about pane (I5) | Pane strip action seeds one frozen chip (host, cwd, line range) | 08 |
| Adaptive inspection (I4) | Inspector ≥1080 px beside the terminal, yields first | 08 |
| Approval navigation (I6) | Extend `NeedsReviewIndicator` into the activity row's review state | 08 |
| Workspace continuation, Home | After the parent Home work is committed | 08+ |
| Settings, Appearance Studio | [SETTINGS_PLAN.md](SETTINGS_PLAN.md) | 08 |

## Try it

```sh
cd "$(git rev-parse --show-toplevel)"   # the design-lab.local worktree
GLYPH_FIXTURE_CHUNK_MS=28 node design/phase07/tools/fixture-ai.mjs &   # optional, for Ask Glyph without a model
GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch
```

Then ⌘⇧L for Ask Glyph beside the terminal. To use the fixture, choose **Local / OpenAI-compatible** with `http://127.0.0.1:1234/v1` in Settings → Models (the sandbox used for evidence already has it).
