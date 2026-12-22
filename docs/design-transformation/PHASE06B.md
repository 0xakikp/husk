# Phase 06B · Production experience fidelity

Status 2026-12-22: **complete to the visual-approval checkpoint**. Phase 07 has not started. Writer: Claude Code. Branch `design/transformation`. The target is the approved CORE experience (Direction D, [CORE.md](CORE.md), the native study in `design/native`). No new direction was introduced.

Scope: structural changes to real production components, so the Glyph Dev build behaves like CORE. Every production control and command is kept; none were removed for looks. Coverage is unchanged at 68 groups / 150 references / 128 commands.

## 1. Evidence

All captures are 1280×790 window-id captures (`screencapture -l`) of a single window, made in the [sandbox profile](DEV_PROFILE.md#sandbox-profile). They show synthetic fixture content only. Every frame was reviewed before it was committed.

| Set | Path | Source |
|---|---|---|
| CORE | `design/review/phase06b/core/{workspace,split,palette}.png` | Live native study, `design/native` |
| Phase 06 | `design/review/phase06b/phase06/{welcome,workspace,split,palette}.png` | Commit 2069533 build in the sandbox |
| Refined 06B | `design/review/phase06b/refined/*.png` | This phase. Welcome, workspace, split, palette, side by side, focus, restored, sidebar hidden, editor, ⌘1 from editor, session restored, widths 900/1100/1280/1600 |
| Matched triptychs | `design/review/phase06b/compare/{workspace,split,palette}-core-phase06-refined.png` | CORE, Phase 06 and 06B side by side, same size and content |
| Recording | `design/review/phase06b/recordings/06b-keyboard-interactions.mp4` (+ `-keyframes.png`) | 60 window-id frames at 5 fps. Palette → Focus → Restore → ⌘B ×2 → ⌘D → 1000 px yield → 1280 px return |

The recording is stop-motion, not a screen recording. Region recording (`-R`) records whatever lies on screen, so it is banned (§6). Each frame is a window capture taken roughly every 0.25 s. Motion timing therefore cannot be judged from the video. Timings come from the tokens (§4) and are verified by tests.

## 2. Discrepancy matrix

CORE references point into `design/native/style.css` (`s:`) and `design/native/main.tsx` (`m:`). "Fixed" means the change is in production source with a test, and is visible in the refined captures.

| Area | CORE reference | Phase 06 state | 06B correction | Evidence | Remaining gap |
|---|---|---|---|---|---|
| Title bar | s:58 header 0 14px 0 82px, gap 4; lockup, sidebar toggle, `workspace / context` crumb, Jump to, Ask Glyph, Side by side | Lockup, workspace name, search, Ask Glyph, Settings gear | `AppHeader` restructured: sidebar toggle (aria-expanded), Location crumb with `headerContext()`, Side by side pairing bound to the real docked composer (`reportComposerOpen`). Gear moved to the rail. Responsive: crumb context hides ≤1000 px, pairing ≤600 px | refined/workspace, compare/workspace | None structural |
| Side rail | Icon rail, settings at foot | Settings in header, rail fills | `SidebarRail` reserves a foot Settings slot (`sidebar-rail-settings`, aria-pressed). Overflow math accounts for it | refined/*, SidebarRail tests | — |
| Workspace identity | s:196–218 mark 35×38, radius 12 4 12 4, 16 px name, 13 px detail | Absent | New `WorkspaceIdentity` (initial, name, "Local workspace" or "SSH · host") in `SidebarHost` | refined/workspace | — |
| Explorer | s:232 h3 11 px uppercase .11em; rows calc(h−2px); TS badges; expanded tree; Working set (m:391) | Generic header and rows | Header becomes the 11 px uppercase label. Rows 31 px, radius 7, sans 13 px, accent selection. Default width 240 px (CORE clamp at 1280 = 243) | compare/split | Production keeps generic file icons and shows `.git`. The tree does not auto-expand. CORE's Working set has no production feature behind it (adding one would be a new feature, deferred) |
| Main well | s:272 radius 16 5 12 12, right margin 9 | Square, flush | Carbon well radius and margin | refined/* | — |
| Tabs | s:279 tabrow 42 px #232627, 5 9 0 padding; s:297/625 current = inset 2 px underline + 17×2 cap | 34 px row, plain active state; "+" at the far right | Tab row 42 px, 37 px chips, accent underline and cap. "+" follows the tabs (`flex: 0 1 auto`). Split tabs show "· n" (aria label "n panes") | compare/split | — |
| Contextual pane controls | s:151 split / Switch pane / Focus / outline at the tab row end | None (shortcuts and menus only) | `TabBar` `PaneActions` group "Terminal layout" for terminal tabs: Split, Switch pane, Focus/Restore (aria-pressed), Session outline (aria-pressed). Each calls the existing production action (`splitLeaf`, `focusLeaf`, maximize, timeline view) | refined/split, focus, restored | — |
| Split panes | s:332 paneTitle 12/29; s:338 focused #18231f, inset 2 px accent | 24 px headers, faint focus | 29 px headers, focused tint plus 2 px accent inset, "· focused" suffix, reveal animation on the new pane | compare/split | Divider is 1 px; CORE shows a 2 px gap. Production's resizable divider was kept rather than restyled |
| Focus mode | m:69, m:163 solo hides sidebar and maximizes the pane | Maximize only (⌘⇧↩) | `focusMode.ts`: enter saves sidebar and maximize state, hides the sidebar, maximizes. Leave restores both exactly. Palette command "Toggle focus mode". Terminal focus returns afterwards | refined/focus, restored, recording | — |
| Responsive | m:89–93 sidebar yields when split and width < 1120 | Sidebar kept 240 px; split panes squeezed to ~300 px at 900 px | `sidebarYield.ts`: derived visibility, so the stored state is untouched. Split + < 1120 px + not compact hides the sidebar. ⌘B or a rail destination overrides until the condition ends; ≥1120 px restores it. ≤860 px compact overlay unchanged | refined/width-900, width-900-sidebar-requested, width-1100, width-1280-returned, width-1600 | Inspector and both-sides rules (m:90, m:94) have no production equivalent |
| Ask Glyph pairing | Side by side: chat pairs on the right | Composer existed; no header entry for pairing | Header Side by side / Hide chat mirrors the real composer state | refined/side-by-side | The composer docks on the **left** per the existing `aiLeft` preference (default left). Preference respected, not overridden. Composer internals (emoji chips, mono) are not yet Carbon material |
| Status bar | s:394 12 px, gap 16, padding 0 17 | 11 px, bordered | 12 px, padding 0 17 px, no border, chrome surface | compare/* | Production shows real state (Ready, Local, repo, branch, changes). CORE showed study labels; content intentionally differs |
| Typography | Geist chrome, terminal font independent | Same | Header and explorer weights and sizes per CORE. CSS guard test still bans terminal selectors, `--font-mono` and line-height in Carbon chrome | GlyphCarbonShell test | — |
| Icons | Hugeicons 17/1.65 | Mixed sizes | Header and tab actions at 17 px / 1.65 | refined/* | Explorer file-type badges (see Explorer) |
| Borders, depth | 1 px #393e3e lines; no glass or blur | Mixed | Guard test allows only the two accent insets as box-shadows and bans filter, blur and glass | GlyphCarbonShell test | — |
| States | Hover, selected and pressed via carbon-selection/accent | Partial | Tab actions, rail Settings, palette rows and explorer rows use the tokens | refined/* | Hover not captured (pid clicks and hover do not land, §6) |
| Motion | s:743 enter (7 px, .4), s:749 reveal | None | `glyph-enter` on sidebar panels, `glyph-reveal` on new panes. Durations only from `--glyph-*` tokens, which drop to 0 under reduced motion. No delays | Guard test bans literal timings | Reduced motion not toggled at the OS level (§5) |
| Palette | s:721 min(560, 87%), radius 14, #222627, 16 px input, 38 px rows | Default dialog | Carbon palette geometry and selection | compare/palette | Ranking puts wallpapers above "Open settings" (production ranking unchanged) |
| Welcome | — | "Welcome to HUSK", Husk copy | Glyph copy via BRAND. Welcome start card uses Carbon material | refined/welcome | Each new pane prints the production welcome banner; CORE shows none. The setting exists (`showWelcomeOnStartup`) and was left on |
| Keyboard | ⌘1–9 work everywhere | ⌘1–9 and ⌘T inert while Monaco focused | `shortcutScope.ts`: terminal → allowed. Monaco → only Digit1–9 without Shift/Alt (Monaco keeps its own bindings). Other form fields → blocked | refined/editor-cmd1, shortcutScope tests | ⌘T stays inert in Monaco by design (Monaco's own binding) |

## 3. Branding

Rules from GLYPH_REPOSITORY_MIGRATION.md and `src/brand/brand.ts` apply. User-facing copy says Glyph, the assistant is "Ask Glyph", and nothing is called "Glyph AI".

| Bucket | Decision | Done |
|---|---|---|
| A · user-visible UI copy | Rebranded | 118 lines across settings, composer chrome, toasts, errors, git, Kubernetes, notes, explorer, Welcome, About, notifications. "Husk AI" → "Ask Glyph". Tests updated to the new copy, not removed |
| A · kept | `Husk config:` error family (`nativeConfig.ts`, `config.rs:106` prefix may be string-matched); legacy theme display name "Husk" (`terminalTheme.ts`, id `husk`); 23 Rust strings including the macOS app menu `Husk` (`lib.rs:52`) | Listed for Phase 07 |
| B · model-facing prompts | Unchanged: `huskContext.ts`, agents default name and system prompt, CLI planner prompts (claude/codex/gemini/kimi), Task Mode, Terminal Pilot, action-result transcripts, workspace-change status, Project Lens (local and remote must change together) | Changing them changes AI behavior, and saved agents in `~/.husk/agents` would not migrate. Needs explicit approval |
| C · compatibility | Unchanged: identifiers, env vars (`HUSKV2_TERMINAL`, `HUSK_USER_ZDOTDIR`), protocol markers (`husk-action`, OSC `husk;`, `husk-path-v1`), storage keys, `~/.husk`, `ask-husk` view, theme id, crash tag, events, repository URLs | Never |
| D · comments | Unchanged (about 115) | — |

## 4. Interaction fidelity

| Behavior | Verified how | Result |
|---|---|---|
| Split creation | ⌘D and Split button path; the new pane reveals from its edge | Three live PTYs, no output loss |
| Switch pane | `focusLeaf` cycling | Focus strip and the "· focused" label follow |
| Focus / Restore | Palette command, native | Sidebar and maximize restored exactly. Terminal regains focus |
| Sidebar | ⌘B, rail and yield | Stored state kept across the yield |
| Terminal ↔ chat | ⌘⇧L and Side by side | Composer docks; draft and terminal output kept (production components, nothing remounted) |
| Editor | `files:router.ts` → Monaco; ⌘1 back to the terminal | Works |
| Session restore | ⌘Q and relaunch | Split layout restored with fresh shells, no command replay. Open editor tabs are not restored (pre-existing) |
| Responsive | 900, 1000, 1100, 1280, 1600 px | §2 Responsive |
| Motion | Tokens `--glyph-press 90ms`, `change 160ms`, `panel 220ms`, `arrival 420ms` | No delays. Reduced motion sets all to 0 s |
| Terminal DNA | [FIDELITY.md](FIDELITY.md) | Terminal font, line height, colors and cell grid untouched. CSS guard enforces it. The yield exists so chrome never compresses split terminals |

## 5. Not verified, or limited

- **Theme switch via Settings** was not driven natively: it needs a click on the native select, and pid clicks do not land (§6). Unit tests cover the live switch. A manual check is still open.
- **Reduced motion**: the OS setting was not changed. Covered by the token reset and guard tests.
- **VoiceOver, IME, 200% zoom**: still open gates.
- **Hover states** were not captured.
- **First editor mount** activates the window once (WebKit/Monaco focus). The sb.sh focus guard returned focus each time. The recording run saw four such activations, and none of the input reached another app (pid-targeted).
- **Tailscale and Ports** status read system state. The sandbox cannot isolate them, and none appear in the captures.
- **Palette ranking**, **welcome banner per pane**, **composer material**, **explorer badges**, **Working set**, **2 px split gap** and **composer side**: see the matrix.

## 6. Safe native verification

Implemented before any further native interaction (details in [DEV_PROFILE.md](DEV_PROFILE.md#sandbox-profile)).

- **Sandbox profile**: synthetic home at `/private/tmp/glyph-dev-sandbox` (no account name in captured paths) with no links to the real home. Fixture repository `relay`, synthetic Git identity, empty SSH config, empty kube and Docker config, the operator's p10k theme files copied (theme only, no config).
- **Environment allowlist**: `env -i` with a minimal PATH. `SSH_AUTH_SOCK` dropped. `DOCKER_HOST` points at a nonexistent socket. Kube, AWS, gcloud, Azure and gh config are profile-local.
- **Credential isolation**: Keychain service prefix `glyph-dev-sandbox.` (debug builds and sandbox only).
- **Clipboard isolation**: a Vite alias replaces the clipboard plugin in Glyph Dev builds only (the production bundle has zero sandbox references). A `navigator.clipboard` override and capture-phase copy/cut/paste guards keep a profile-local seeded clipboard. The palette shows only "glyph sandbox clipboard".
- **Input**: `post.swift` delivers keyboard events with `CGEvent.postToPid` to the verified sandbox pid (`sb.sh` refuses a pid whose environment lacks `GLYPH_DEV_SANDBOX=1`). Events never pass through the HID stream, so the operator's typing and other apps are unaffected. Foreground state is not relied on. The guard returns focus if the app activates itself.
- **Capture**: window-id only. No `-R` region capture.
- **Never touched**: real SSH hosts, clusters, Docker, the operator's shell config, the installed HUSK app or its data.

## 7. Checks

See [HANDOFF.md](HANDOFF.md) for the final numbers of this checkpoint.

## 8. Stop

Stop for visual approval. Proposed Phase 07 scope, if approved: bucket B prompt migration with agent-file migration; explorer type badges and Working set (design decision); composer Carbon material; Settings theme manual check; VoiceOver and reduced-motion passes; open gates from PHASE06 §9.
