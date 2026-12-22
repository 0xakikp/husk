# Settings and Appearance Studio · Phase 08 plan

The Phase 07 brief (§3, §4) asks for the design and architectural requirements now, with implementation scheduled in Phase 08. Constraints:

- Every existing setting, preference, provider and configuration contract is preserved.
- No settings are removed to look minimal.
- No duplicate settings system.

## 1. Current architecture (audited)

**Shell.** `src/settings/SettingsPage.tsx` is hosted inline (`WorkspacePanels.tsx:381`) or in its own window (`SettingsWindow.tsx`). It contains:

- a toolbar save status;
- a retry banner;
- sidebar search (shadcn `Input`);
- section nav with inline SVG icons (the AI icon is a sparkle);
- utility nav (Tools, About);
- sub-tabs;
- a lazy page.

**Pages** (`src/settings/files/`):

| Page | File |
|---|---|
| General | `GeneralFile` (general) |
| Terminal | `TerminalFile` |
| Editor & Files | `EditorFile` |
| Appearance | `AppearanceFile` |
| AI & Models | `AiModelsFile` → `ModelsFile` |
| Permissions | `PermissionsFile` |
| Agents | `AgentsFile` |
| Prompts | `PromptsFile` |
| Integrations | `McpFile` (820 lines) |
| Command tools | `ToolsFile` |
| Sync | `SyncFile` |
| Privacy & Data | `PrivacyFile` (+ `CrashFile`, `TerminalHistorySettings`) |
| About | `ManifestFile` |

Also `SetupAssistantDialog` (989 lines).

**Controls** (`src/settings/config/controls.tsx`): `CfgRow`, `CfgBool` (role=switch rendering "true/false"), `CfgEnum` (native select in quotes), `CfgSlider`, `CfgColor`, `CfgText`, `CfgStr`, `CfgAct`, `CfgBlock`, and the ASCII `CfgArt` banners. These were built for a config-file metaphor. `config-theme.css:339-380` hides the punctuation under `.settings-native-form`.

**Data path.**

- `usePrefs`/`setPrefs` (`preferences.ts`) validate and write localStorage `huskv2.prefs.v2`.
- `persistNativeConfigSection` diffs the change and debounces a Tauri `config_patch` by 250 ms (`nativeConfig.ts`).
- The change is broadcast cross-window.
- Status comes from `useNativeConfigStatus`.
- Agents are stored as Markdown files.
- Unsaved drafts are tracked in `settingsDrafts.ts`.

**Search.** `settingsSearch.ts` keeps a hand-maintained index (`workspaceFields`), does token-AND ranking, and remaps legacy deep links. A result jumps to `[data-setting-key]` and highlights it for 2.4 s.

**Feedback.** There is one toolbar label (Saving…, Changes pending, Unsaved draft, Saved locally, Not saved). Field errors render `.settings-field-error` with role=alert. There is no per-field saved state.

**Appearance today.** The only live preview is the terminal palette sample. Wallpaper has a thumbnail.

- Fonts, size, line height and cursor live on the Terminal page.
- Interface type, density and materials have no settings at all.
- Theme is a select: Carbon, Graphite, Pitch Black, Light.

## 2. Design requirements (CORE language)

- **Navigation:** a CORE-style left list with a 33 px row, 11 px uppercase group labels, the 2 px accent edge on the current item, and Hugeicons (no sparkle). The current section is announced. The rail and window identity stay stable, as with I7.
- **Search:**
  - A field at the top of the navigation, 16 px, in the palette material.
  - Results grouped by section, with the matched label highlighted.
  - Enter jumps and focuses the control; Esc returns to the section.
  - The search index becomes generated from the control declarations (below) rather than hand-maintained.
- **Hierarchy:** section title 20/580; group title 13/570; row label 14/520 Geist; explanation 13/1.5 secondary, at most two lines, with "More" disclosure for long help. A literal value such as a path or command uses JetBrains Mono.
- **Rows:** label and explanation on the left, the control on the right on wide screens, stacked below 720 px. Row min-height 52 px with 16 px vertical rhythm. Related rows are grouped by spacing, not boxes: no nested cards.
- **Controls** (one primitive set replacing `Cfg*` rendering; the props contracts stay):
  - Switch: 34×20, accent track, label clickable, visible "On/Off" for screen readers.
  - Select: custom listbox in palette material, 38 px options, type-ahead. The native element remains as a fallback where there is no space.
  - Slider: track plus a numeric input in sync, unit shown, live preview where it applies.
  - Text and path inputs: 34 px, mono for literals, inline validation.
  - Segmented choice for 2–4 options (e.g. dock side, cursor shape).
  - Colour: swatch grid from the Carbon palette plus a custom picker. Legacy saturated presets stay available under "More colours".
- **Feedback:**
  - Per-row saved tick (fades after `--glyph-arrival`).
  - Toolbar state kept.
  - Errors appear inline under the row with role=alert and the retry action.
  - Unsaved drafts are kept with the existing confirm flow.
  - "Could not save Glyph config" copy (branding follow-up; the Rust prefix `Husk config:` is compatibility-sensitive).
- **Keyboard:**
  - Tab through rows. Arrow keys within nav and segmented controls.
  - ⌘F focuses search. Esc leaves search.
  - Every control has a visible 2 px ring.
- **Responsive:** the nav collapses to a section select below 720 px. Content max width is 760 px. Settings stays usable in the separate window down to 560 px.
- **Motion:** section change crossfades at state timing (160 ms), with no slide of the whole page. The saved tick uses arrival timing.

## 3. Appearance Studio requirements

A dedicated Appearance experience with a **live preview stage**. The stage reuses real production renderers:

- an embedded mini workspace using the same CSS tokens;
- a real xterm instance fed static sample bytes. It is not a PTY and has no shell.

Live and reversible previews:

| Group | Controls | Applies to |
|---|---|---|
| Interface | Theme (Carbon, Graphite, Pitch Black, Light), material (Carbon now; Glass/Noir remain exploratory and need approval), accent, interface typeface (Geist/Inter), interface density (Comfortable/Compact → glyph row/pad/header/footer tokens) | Interface only |
| Terminal typography | Font family, size, line height, letter spacing, padding | Terminal only |
| Cursor | Shape, blink, colour | Terminal only |
| Colour | ANSI palette (16 colours, palette presets), selection | Terminal only |
| Background | Wallpaper, fit, blur, opacity, transparency, editor opacity | Window |
| Motion | System / Reduced / Off, "Preview motion" replay | Interface |

Interface and terminal typography are independent. The preview proves it: changing Geist/Inter leaves terminal metrics untouched, as the native capture.ts:133-158 asserted.

Architecture (no duplicate settings system):

1. **`previewPrefs(patch)` overlay.** A transient in-memory layer composed over `getPrefs()` and consumed only by appearance appliers. These are `applyWindowChrome`, `applyWallpaper`, `buildTermOptions` and the editor theme.
2. **Opening the studio snapshots the applied state. Cancel or Esc restores it.**
3. **Apply calls the existing `setPrefs` once,** so validation, the native config diff, the debounce and the cross-window broadcast are unchanged.
4. **The preview never writes localStorage or native config.**
5. **On a crash or window close the preview is lost and saved state is intact.**
6. **Terminal preview changes apply to the preview xterm only until Apply.** Live sessions then update through the existing live-switch path (06: theme switch keeps the session). PTYs are never recreated.
7. **Tests:**
   - preview does not mutate stored prefs;
   - Cancel restores the computed CSS variables and terminal options;
   - Apply equals one `setPrefs` call;
   - interface typography changes leave terminal options identical.

## 4. Page audit summary (what each page needs)

| Page | Notes for Phase 08 |
|---|---|
| General | Welcome name, startup, timeline learning. Long explanations to disclosure |
| Terminal | Move typography and cursor into the Appearance Studio stage and keep links here (one source of truth: same prefs). Welcome banner scope (Phase 07 adds the pref) |
| Editor & Files | Monaco options. Carbon selection colour |
| Appearance | Becomes the Studio (§3) |
| AI & Models | Provider cards with real status ("needs key", "local endpoint", "signed in"). Never probe from the page (existing rule) |
| Permissions | Context budget and broker policy text. Keep the exact policy language |
| Agents | Agent list with icons rather than emoji (user-chosen icons remain user data). Markdown file location shown as a literal |
| Prompts | Template list. Built-in icons mapped |
| Integrations (MCP) | 820-line page: split into list → detail. Test results inline |
| Command tools | Setup assistant entry |
| Sync | Passphrase flow. Keep the warnings verbatim |
| Privacy & Data | Crash reporting, terminal history retention. Explicit data-location literals |
| About | Version, updates (dev build explains disabled), licences |

## 5. Verification for Phase 08

- Every existing `data-setting-key` resolves.
- Search finds every row.
- The prefs and config snapshots before and after a no-op visit are identical.
- Keyboard-only pass.
- 200% zoom.
- VoiceOver labels.
- Matched captures against B studio.
- A recording of preview, cancel and apply (R method).
