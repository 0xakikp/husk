# Glyph · Phase 06 review checkpoint

Approved 2026-12-22 (production integration). Writer: Claude Code, after an operator-confirmed handoff from Codex. For audit by Astra. [Handoff](HANDOFF.md) · [Dev profile](DEV_PROFILE.md) · [Phase 05 reference](PHASE05.md) · [Tracker](PHASE05_TRACKER.md)

## 1. Launch it

```sh
cd "$(git rev-parse --show-toplevel)"   # the design-lab.local worktree
scripts/glyph-dev.sh run        # build (~80 s warm) and open "Glyph Dev"
```

You get the **real production app** (src/, src-tauri/) as a debug build in a Dock app with the Porcelain icon, the Glyph lockup and Carbon. The terminal, files, editor, Git, AI, Docker/K8s/SSH and tools are all the production implementations. Isolation: `~/.glyph-dev/home` as HOME, a separate WebKit store, `glyph-dev.*` Keychain services, no self-update, no crash reports. Your preferences are **copied** once and set to Carbon. Details and reset instructions: [DEV_PROFILE.md](DEV_PROFILE.md).

## 2. Commits (local, `design/transformation`)

| Commit | Scope |
|---|---|
| af29835 | Isolated Glyph Dev launcher; Keychain namespace (debug only); updater and crash-report guards; capture/drive/fixture tooling; baseline captures |
| eeb03c5 | Carbon as an opt-in production dark theme (prefs → window chrome → tokens → terminal well → Monaco → picker, preset); dev profile seeds Carbon |
| 044c94a | Direction F lockup and Ask Glyph across real chrome; CORE shell treatment of header, rail, well, tabs and footer (Carbon only) |
| (this doc) | Evidence, tracker, handoff |

No push, tag, release, version change, installed-app change, identifier/storage/credential change or repository rename.

## 3. Implemented production components

| Surface | Production component | Change |
|---|---|---|
| Application icon | Dev wrapper `Info.plist` → `design/glyph/icons/icon.icns` | Porcelain in Dock and App Switcher. `src-tauri/icons` holds the same export, pinned by `src/releaseIdentity.test.ts` (glyph README). |
| Title bar / header | `shell/AppHeader.tsx` | Lockup from master vectors (tested verbatim); drag region preserved; Ask Glyph with mark. Carbon: 49 px, CORE search field. |
| Primary navigation | `sidebar/SidebarRail` | Carbon: borderless, raised selection, Glyph motion tokens. |
| Workspace shell | `App.tsx` `.precision-content` | Carbon: terminal/editor column as one canvas well with a soft edge. |
| File explorer | `SidebarHost` panel | Carbon surface and header rhythm; behaviour untouched. |
| Terminal tabs | `shell/TabBar.tsx` | Ask Glyph tab; Carbon: 44 px row, active tab joins the well with an accent cap; per-tab colours keep their spine. |
| Split panes, PTY | `terminalPanes`, `terminal/registry` | **Unchanged.** Only the theme background differs (#101213). |
| Status bar | `statusbar/StatusBar` | Carbon: 30 px, no rule. |
| Command palette | `command-palette` | Inherits Carbon tokens; unchanged behaviour. |
| Settings | `AppearanceFile`, presets | Carbon option and preset; Ask Glyph section. |
| Editor | `editor/monacoEnv` | `glyph-carbon` Monaco theme aligned with tokens (tested). |
| Ask Glyph | `TerminalAiComposer`, `ChatWindow`, Welcome | Copy only; providers, broker and permissions untouched. |
| Shared tokens | `styles/glyph.css` (Phase 05), `carbonTheme.css`, `GlyphCarbonShell.css`, `brand/` | Every Carbon rule is scoped to dark Carbon (tested), so Graphite, Pitch Black and Light are unchanged. |

## 4. Terminal identity (Phase 04 contract)

Unchanged: font stack and size, line height, letter spacing, cursor style/blink/accent, ANSI palette, padding, scrollback, PTY lifecycle, shell integration, prompt. Carbon changes only the well colour, and a live switch never recreates the session (`Terminal.theme.test.ts`). The CSS guard forbids Carbon shell selectors that touch `.xterm`, terminal hosts, mono font, line height or letter spacing. Compare natively: [before](../../design/review/phase06/before/terminal.png) vs [after](../../design/review/phase06/after/terminal-carbon.png) — same Iosevka 14 / 1.6 rows, insets and prompt.

## 5. Native verification (macOS, debug build, 1280×790 unless noted)

Driven through System Events and CGEvent into the real window; captured window-only (`screencapture -l`). Evidence profile: neutral config plus the documented terminal settings, and the relay fixture repository.

| Check | Result | Evidence |
|---|---|---|
| Launch from the Dock bundle, isolated HOME | Pass. Process HOME = profile; lsof shows only the profile `state.sqlite`; WebKit store per bundle id. | DEV_PROFILE.md |
| Session restore | Pass. "layout restored · fresh shell · last … exit 0"; no command replay. | after/graphite-identity.png |
| Brand on unchanged theme | Pass (Graphite with lockup and Ask Glyph). | after/graphite-identity.png |
| Carbon | Pass (via config; startup hydration). | after/workspace-carbon.png |
| Real commands, Git, ANSI | Pass. | after/terminal-carbon.png |
| ⌘D split, second PTY | Pass. | after/split-carbon.png |
| ⌘T new tab, ⌘1 switch | Pass with the physical key code; panes and output retained. A `keystroke "1"` automation path did not fire (automation artifact). | after/cmd1-tab-return.png |
| Palette file search | Pass with the `files:` scope. | after/palette-files-carbon.png |
| Open editor from palette | Pass (Monaco, Carbon theme). | after/editor-carbon.png |
| Ask Glyph | Pass. Real composer, honest "needs setup" (no key in the evidence profile). | after/ask-glyph-carbon.png |
| Narrow 900 / 960 and wide 1600, back to 1280 | Pass. No lost output; layout adapts. | narrow-900, split-960, wide-1600, split-1280-restored |
| Editor-focused ⌘1–9 | **Finding** (pre-existing): global shortcuts skip any textarea outside xterm (App.tsx:715–719), so tab switching does nothing from Monaco. | after/finding-editor-shortcuts.mp4 |
| Theme switch via the Settings UI | Partial. Settings → Appearance reached natively; the native select popup did not accept synthetic arrow/Return. Unit-tested; needs a manual check. | — |

### Evidence handling

Removed and **not committed**: an unscoped palette capture and two recordings. They showed operator clipboard text, the operator's live Docker containers and, after a window resize during region recording, other desktop windows. The palette surfaces real system data (clipboard history, Docker) that profile isolation cannot hide. Rules adopted: scope palette queries before capturing, never resize during region recordings, and `drive.sh` refuses input unless Glyph Dev is frontmost. That guard was added after an operator keystroke reached the dev terminal during a focus change, and later blocked input twice while the operator used another app. One scripted step typed into the editor because focus stayed in Monaco; it was undone in the buffer and the fixture on disk was verified unchanged.

## 6. Regression results

| Suite | Before (baseline) | After |
|---|---|---|
| TypeScript `tsc --noEmit` | clean | clean |
| Vitest | 4,187 passed / 2 skipped | **4,200 passed / 2 skipped** (307 files; +13 new) |
| Rust `cargo test` | 213 | **215** (+2 dev_profile) |
| Preflight coverage | 68 groups, 150 refs, 128 commands | unchanged, no TSV drift |
| Round 02 / updater fixtures / `updates.test.mjs` | pass | pass |
| `git diff --check` | — | clean |

Changed assertions (intended behaviour, none relaxed): the theme picker lists Carbon; the header brand is the lockup and Ask Glyph copy is used. The Welcome AI-disabled negative check now targets "Ask Glyph" so it cannot pass vacuously.

New tests: dev profile never updates or reports (2); Keychain namespace (2 Rust); Carbon tokens, AA contrast and Phase 05 values (5); Carbon window chrome; live Carbon terminal switch; Monaco Carbon alignment; logo vectors equal the masters; Carbon shell scope, terminal exclusion and motion tokens (3).

## 7. Performance (debug build; relative only)

- Build: ~80 s warm (Vite ~25 s, debug Rust ~50 s).
- `open` → window: 3.45 / 3.80 / 3.40 s over three runs. This includes the launcher mirroring the home directory; release startup is not measured here.
- App process RSS after 10 s: 139–143 MB (WebKit content processes excluded).
- Vite still warns about chunks over 500 kB and mixed static/dynamic imports. These predate this phase; the bundle budget script was not run (it rewrites tracked `dist`).

## 8. Known limitations

- Production default theme remains Graphite. Carbon is opt-in and becomes the default only by a later decision.
- Branding is UI chrome only. AI system prompts (`ai/huskContext.ts`, `providers.ts`), the terminal welcome art ("Welcome to HUSK") and about 200 further strings still say Husk. Changing prompts alters model behaviour and needs its own review.
- The workspace identity card, Split/Focus/outline controls in the tab row, and the contextual inspector (I2, I4) from CORE are not yet integrated.
- Below about 960 px the sidebar keeps its width and the terminal welcome banner overlaps (pre-existing; I4).
- Not tested: VoiceOver, IME, 200% zoom, reduced motion, light theme with the new chrome, Windows/Linux, long soak, a real AI provider (needs your key in Glyph Dev Settings or `GLYPH_DEV_AI_CLI=1`), signed upgrades.

## 9. Phase 07 proposal

1. Decide whether Carbon becomes the default for new installs and how existing users opt in. Then make the light theme Glyph-consistent.
2. Branding inventory: AI identity prompts (behaviour review), terminal welcome art (Phase 04 fidelity review), remaining copy, then launcher icons after naming clearance.
3. Integrate the CORE workspace identity card, tab-row Split/Focus, the session outline (I2) and the shared inspector (I4) on production registries; collapse the sidebar before compressing panes.
4. Let workspace navigation shortcuts work from Monaco without stealing editor keys.
5. Accessibility pass (I9): VoiceOver, tab order, 200% zoom, reduced motion. Manually check the theme switch via the Settings UI.
6. Signed-upgrade lab, release-build performance and the bundle budget run in a disposable checkout.
7. Advance the tracker rows below from "Carbon integrated" to closed with full original checks.
