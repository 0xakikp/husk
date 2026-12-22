# Phase 08A · Settings and Appearance Studio

Status: implemented on 22 December 2026, committed locally, and **stopped for operator visual review before Phase 08B**. Writer: Claude Code. Branch `design/transformation`.

Settings is rebuilt in the CORE language with every option preserved. Appearance becomes a live, reversible Studio that previews through the real appliers. The terminal welcome banner gains its approved scope preference.

## What landed

### Preferences (`src/settings/preferences.ts`)

All new keys go through the existing allowlist validator and native `[preferences]` table. No new store was added.

| Key | Values (default) | Notes |
| --- | --- | --- |
| `terminalWelcomeScope` | `first` / `every` / `off` (`first`) | Migration: existing profiles keep their behaviour through the legacy `terminalWelcomeEnabled` (true → `every`, false → `off`). New profiles get `first`. The legacy boolean is kept in sync for older readers. |
| `terminalLetterSpacing` | 0–4 (0) | Passed to xterm `letterSpacing`. |
| `terminalPaddingMode`, `terminalPadding` | `auto` / `custom` (`auto`), 0–32 (16) | Custom padding sets `data-terminal-padding` and `--terminal-pad-x`. Auto keeps Glyph's insets. |
| `terminalCursorColor` | `""` (accent) or a hex colour | Normalised. It overrides only the terminal cursor colour. |
| `interfaceFont` | `theme` / `geist` / `inter` / `system` (`theme`) | Sets `--font-sans` and `--glyph-ui`. Terminal and editor fonts stay independent. |
| `interfaceDensity` | `comfortable` / `compact` | Sets `data-density`: tab and explorer heights (42→36, 31→26) and Settings row height. |

### Terminal

- `src/terminal/terminalOptions.ts` contains `terminalOptionsFor(prefs)`, a pure xterm options builder.
- Live terminals (`registry.ts`) and the Studio preview both use it, so the preview cannot drift from what terminals receive.
- The welcome banner honours the scope; first-pane-only is claimed once per window (`terminalWelcomeState.ts`).

### Settings shell (`SettingsPage.tsx`, `config/controls.tsx`, `config/config-theme.css`)

**Layout and navigation**
- Grouped navigation (Workspace, Intelligence, Data) with Hugeicons.
- Roving tabindex, so the navigation is one Tab stop; arrows, Home and End move within it.
- A sticky page header with save status. The duplicate toolbar is removed.
- Content is at most 760 px wide; the Studio widens to 1160 px.
- Below 600 px of content width, rows stack. Below 720 px of window width, the navigation becomes an area picker.

**Search**
- ⌘F focuses search. It also works when focus has fallen to `<body>`.
- Results are grouped by section, and groups are ordered by best match, so the top result shown is the one Return opens.
- ArrowDown moves into the results; Escape clears the search.
- Matches in a setting's name rank above keyword-only matches.
- Autocapitalisation and spellcheck are off.

**Controls**
- Sentence-case labels; two-line help text with More/Less.
- A per-row "saved" tick that appears only for that row's own writes.
- Switches. Segmented radiogroups for four or fewer short options, with full keyboard support. Selects for longer lists.
- Sliders with a value readout; colour presets.
- No config-file punctuation, brackets or quotes.

**Focus**
- Settings takes focus on open and whenever its tab becomes active again, or when "Open settings" runs while it is already active. It never takes focus from a field the user is typing in, or over a deep-link target.

**Text**
- 39 action labels are sentence-cased across Prompts, Tools, Terminal history, Agents, MCP and Models.

### Appearance Studio (`src/settings/studio/`, `files/AppearanceFile.tsx`)

**Draft model**
- `studioDraft.ts` holds 19 keys. Draft changes preview immediately and are saved only by Apply, which makes one `setPrefs` write.
- Cancel discards the draft, and Reset to defaults drafts the defaults; both need Apply to save.
- Unsaved drafts take part in the Settings draft guard.

**Window preview** (`appearancePreview.ts`)
- Interface keys preview on the whole window through the real `applyWindowChrome`:
  - theme, accent and animations;
  - interface font and density;
  - wallpaper and its opacity.
- The preview never persists, and it ends on unmount.

**Stage** (`StudioTerminal.tsx`)
- A real xterm with no PTY renders synthetic sample output with `terminalOptionsFor(draft)`. Terminal-only keys preview here and nowhere else.
- The stage is inert, so it has no Tab stop and takes no input.
- It sits under the sticky header at whatever height the header wraps to.

**Groups**
- **Theme & colour:** Theme, Accent, and the Pitch Black ANSI palette (explained when unavailable).
- **Interface:** font, density and animations.
- **Terminal text:** font, size, line height, letter spacing, bold, and padding.
- **Cursor:** shape, blink and colour.
- **Wallpaper & transparency:** built-in gallery, local file (shows its name only), opacity, blur, fit, and editor opacity.

**Keyboard**
- Apply and Cancel return focus to the Studio heading.

**Ask Glyph and the rest of Appearance**
- Dock and conversation text size are on the page.
- Panel transparency, presets, wallpaper folder and custom CSS sit in disclosures. Presets are disabled while a draft is open.

### Workspace focus safety (`src/shell/WorkspacePanels.tsx`)

Inactive layers stay mounted but invisible. Native verification showed that focus restored into one could send keystrokes somewhere the user cannot see. Focus that lands in a hidden layer (`data-workspace-layer`) now moves to the active layer:
- the terminal, through `focusActiveTerminal`;
- Settings, through `SETTINGS_FOCUS_EVENT`;
- otherwise, the focus is cleared.

## Evidence

**Checks**

| Check | Result |
| --- | --- |
| `tsc --noEmit` | Clean |
| Vitest, full suite | 319 files; 4,263 passed, 2 skipped |
| `cargo test` | 216 passed |
| `node design/preflight/coverage.cjs` | 68 rows, 150 references, 131 commands. That is 128 original commands plus 3 sandbox `dev_profile` commands, unchanged. |
| round02, updater, `scripts/updates.test.mjs`, `git diff --check` | Pass |

**Native evidence** in `design/review/phase08a/`, from the sandbox profile with window-id captures only:
- `settings/`: General, Terminal (with the welcome scope control), and the narrow layouts (area picker, stacked sidebar, stage first).
- `studio/`:
  - 01 Studio at rest;
  - 02–04 keyboard previews of Graphite, Pitch Black and Light across the whole window;
  - 05 after Cancel (Carbon restored, "Saved locally");
  - 06 letter-spacing draft visible only on the stage;
  - 07 after Apply;
  - 08 live terminals after Apply (spacing applied to real PTYs);
  - 09 compact density previewed on the window.
- `recordings/`: `studio-theme-preview-cancel.mov` (790 frames) and `studio-letter-spacing-apply.mov` (792 frames). Both are continuous 60 fps captures with timing reports: p50 17 ms; p99 32–34 ms; frames arrive only when the window changes.
- The persisted value was checked in the sandbox config: `terminalLetterSpacing = 2` after Apply, back to 0 after restoring, and `interfaceDensity` was absent after Cancel.

## Defects found natively and fixed in this phase

- **Search field.** A legacy `.settings-search` pill style collided with the search field; the wrapper was renamed.
- **Segmented controls** wrapped onto two lines.
- **Keyboard entry into Settings.** Settings could not be reached by keyboard after opening, or after returning to its tab. Running "Open settings" from the palette left focus outside Settings.
- **Focus into hidden layers.** A dialog closing could restore focus into a hidden terminal or editor layer.
- **Disabled buttons.** After Apply or Cancel disabled their buttons, focus fell to `<body>`.
- **Studio stage:**
  - its hidden xterm textarea was a Tab stop;
  - it grew to 24 rows, then lost its first sample lines (it now fits before painting and repaints when fonts load);
  - it slid under the sticky header.
- **Search ordering.** The top result shown differed from the one Return opened, and keyword matches outranked name matches.
- **Palette cards.** Disabled ANSI palette cards used a hard black background in Light.

## Limitations and what is not verified

- **Focus rings.** Glyph is never the key window during automation (the focus guard returns focus to the operator's app), so focus rings are not in the captures. Tab order is verified by unit tests and by keyboard-driven native flows.
- **Accessibility and input.** VoiceOver order, real IME composition and 200% zoom are not verified.
- **OS reduced motion.** The macOS Reduce Motion setting is not toggled. The CSS reduced-motion blocks are unit-tested.
- **Tab return.** Returning to the Settings tab with ⌘1 or ⌘2 was not confirmed natively, because the automation could not switch tabs. Unit tests cover it.
- **Theme coverage.** Manual theme switching is verified for all four themes on the Studio and the window, but not on every Glyph surface.
- **Windows and Linux** are not exercised.
- **Ask Glyph panel transparency** is in the Studio's sibling section, not on the stage, so it does not preview there.

## Assigned to 08B (approved, not started)

- Adaptive side-by-side chat with Auto width, using about 410 px as a reference and keeping saved manual widths.
- Working set (workspace-scoped pins, open, recent and suggested files).

## Recorded for later phases (requirements only)

- [ENGINEERING_ROADMAP.md](ENGINEERING_ROADMAP.md): phases 09–13.
- [TERMINAL_PERSONALIZATION.md](TERMINAL_PERSONALIZATION.md): first-launch onboarding and Terminal Studio. 08A contributes the architecture decisions and the preview surface.
- [COMMAND_CENTER.md](COMMAND_CENTER.md): ⌘K, Ctrl+R history and keyboard continuity.
- [EVERYDAY_EXPERIENCE.md](EVERYDAY_EXPERIENCE.md): everyday productivity, including Beautiful Logs, built on an inventory of the existing implementations.
