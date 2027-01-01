import { lazy, Suspense } from "react";
import { BRAND } from "../../brand/brand";
import { usePrefs, setPrefs } from "../preferences";
import type { ClosedTerminalRetention } from "../../terminal/closedTerminals";
import type {
  WordWrap,
  EditorCursorStyle,
  TerminalCursorStyle,
  LineHighlight,
  LineNumbers,
  RenderWhitespace,
  StartupView,
  TerminalSuggestions,
  TerminalWelcomeScope,
} from "../preferences";
import { openSettingsArea } from "../settingsNavigation";
import { requestWalkthrough } from "../../onboarding/walkthrough";
import { FONT_FAMILIES, isFamilyInstalled, type FontFamilyId } from "../../styles/fonts";
import {
  ConfigEditor,
  CfgArt,
  CfgBlank,
  CfgComment,
  CfgEnum,
  CfgBool,
  CfgAct,
  CfgRow,
  CfgSection,
  CfgText,
} from "../config/controls";
import { BANNERS } from "../config/banners";
import { SettingsPanelPending, SettingsPreviewBoundary, SettingsSplit } from "../config/layout";
import { useNativeConfigStatus } from "../nativeConfig";

/* Previews load with their page only: xterm for Terminal, Monaco for Editor. */
const TerminalPreview = lazy(() => import("../studio/TerminalPreview").then((m) => ({ default: m.TerminalPreview })));
const EditorPreview = lazy(() => import("../studio/EditorPreview").then((m) => ({ default: m.EditorPreview })));

const px = (a: number[]) => a.map((n) => ({ value: n, label: `${n}px` }));
const STARTUP_VIEWS: { value: StartupView; label: string }[] = [
  { value: "home", label: "Home" },
  { value: "workspace", label: "Previous workspace" },
  { value: "terminal", label: "Fresh terminal" },
];

export function GeneralFile({ section = "general" }: { section?: "general" | "terminal" | "editor" }) {
  const p = usePrefs();
  const config = useNativeConfigStatus();
  /* Glass TTY VT220 has no bundled faces and no @fontsource package, so the
     option only does anything once it is installed system-wide. Saying that in
     the label beats letting the pick silently render as the next font. */
  const fontOptions = (Object.keys(FONT_FAMILIES) as FontFamilyId[]).map((id) => ({
    value: id,
    label: isFamilyInstalled(id) ? FONT_FAMILIES[id].name : `${FONT_FAMILIES[id].name} (not installed)`,
  }));

  return (
    <ConfigEditor>
      <CfgArt lines={BANNERS.config} />
      <CfgBlank />

      {section === "general" && <>
      <CfgSection name="profile" />
      <CfgRow name="name" comment="Optional. Personalizes the terminal welcome; Ask Glyph uses it sparingly in replies. Stored locally; sent only with AI requests when set. Clear the field to remove it.">
        <CfgText
          value={p.userName}
          onChange={(userName) => setPrefs({ userName })}
          placeholder={`What should ${BRAND.name} call you?`}
          widthCh={28}
        />
      </CfgRow>
      <CfgBlank />

      <CfgSection name="startup" />
      <CfgRow name="openAtStartup" comment="What is in front when the app launches—not when opening tabs or waking your laptop. Home shows your workspace, sessions and recent work; Previous workspace returns to your tabs as you left them; Fresh terminal starts one new shell instead of the saved layout.">
        <CfgEnum value={p.startupView} options={STARTUP_VIEWS} onChange={(startupView) => setPrefs({ startupView })} />
      </CfgRow>
      <CfgRow name="restoreSession" comment="Remember tabs, pane splits, and working directories between launches. Shells restart fresh; commands are never replayed.">
        <CfgBool value={p.sessionRestoreEnabled} onChange={(v) => setPrefs({ sessionRestoreEnabled: v })} />
      </CfgRow>
      <CfgRow name="walkthrough" comment={`A short tour of ${BRAND.name} and your setup: appearance, terminal, Ask Glyph and workflows. It changes nothing until you choose something.`}>
        <CfgAct onClick={requestWalkthrough}>Show again</CfgAct>
      </CfgRow>
      <CfgBlank />
      </>}

      {section === "editor" && <SettingsSplit
        asideFirst
        asideLabel="Editor preview"
        aside={<SettingsPreviewBoundary><Suspense fallback={<SettingsPanelPending />}><EditorPreview prefs={p} /></Suspense></SettingsPreviewBoundary>}
      >
      <CfgSection name="editor" />
      <CfgRow name="vimMode" comment="Vim keybindings in the code editor.">
        <CfgBool value={p.vimMode} onChange={(v) => setPrefs({ vimMode: v })} />
      </CfgRow>
      <CfgRow name="cursorBlink" searchId="editor.cursorBlink" comment="Blink the editor caret.">
        <CfgBool value={p.editorCursorBlink} onChange={(v) => setPrefs({ editorCursorBlink: v })} />
      </CfgRow>
      <CfgRow name="minimap" comment="Zoomed-out code overview on the right.">
        <CfgBool value={p.editorMinimap} onChange={(v) => setPrefs({ editorMinimap: v })} />
      </CfgRow>
      <CfgRow name="stickyScroll" comment="Pin the current function/class at the top while scrolling.">
        <CfgBool value={p.editorStickyScroll} onChange={(v) => setPrefs({ editorStickyScroll: v })} />
      </CfgRow>
      <CfgRow name="fontSize" searchId="editor.fontSize" comment="Editor text size, in pixels.">
        <CfgEnum<number>
          value={p.editorFontSize}
          onChange={(editorFontSize) => setPrefs({ editorFontSize })}
          options={px([11, 12, 13, 14, 16, 18, 20])}
        />
      </CfgRow>
      <CfgRow name="tabSize" comment="Spaces a Tab key inserts and displays as.">
        <CfgEnum<number>
          value={p.editorTabSize}
          onChange={(editorTabSize) => setPrefs({ editorTabSize })}
          options={[2, 4, 8].map((n) => ({ value: n, label: `${n} spaces` }))}
        />
      </CfgRow>
      <CfgRow name="wordWrap" comment="Where long lines wrap instead of scrolling sideways.">
        <CfgEnum<WordWrap>
          value={p.editorWordWrap}
          onChange={(editorWordWrap) => setPrefs({ editorWordWrap })}
          options={[
            { value: "off", label: "Off" },
            { value: "on", label: "On" },
            { value: "bounded", label: "Bounded" },
          ]}
        />
      </CfgRow>
      <CfgRow name="lineNumbers" comment="Gutter numbering: off, absolute, or relative to the caret (handy with vim).">
        <CfgEnum<LineNumbers>
          value={p.editorLineNumbers}
          onChange={(editorLineNumbers) => setPrefs({ editorLineNumbers })}
          options={[
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
            { value: "relative", label: "Relative" },
          ]}
        />
      </CfgRow>
      <details className="settings-advanced-group">
        <summary><span>Advanced editor</span><small>Caret, highlighting, whitespace, and formatting</small></summary>
        <div className="settings-advanced-group-content">
          <CfgRow name="cursorStyle" searchId="editor.cursorStyle" comment="Shape of the editor caret.">
            <CfgEnum<EditorCursorStyle>
              value={p.editorCursorStyle}
              onChange={(editorCursorStyle) => setPrefs({ editorCursorStyle })}
              options={[
                { value: "line", label: "Line" },
                { value: "block", label: "Block" },
                { value: "underline", label: "Underline" },
              ]}
            />
          </CfgRow>
          <CfgRow name="lineHighlight" comment="How the line your caret sits on is marked.">
            <CfgEnum<LineHighlight>
              value={p.editorLineHighlight}
              onChange={(editorLineHighlight) => setPrefs({ editorLineHighlight })}
              options={[
                { value: "none", label: "None" },
                { value: "line", label: "Line" },
                { value: "gutter", label: "Gutter" },
                { value: "all", label: "All" },
              ]}
            />
          </CfgRow>
          <CfgRow name="whitespace" comment="Render spaces and tabs as faint dots.">
            <CfgEnum<RenderWhitespace>
              value={p.editorWhitespace}
              onChange={(editorWhitespace) => setPrefs({ editorWhitespace })}
              options={[
                { value: "none", label: "None" },
                { value: "boundary", label: "Boundary" },
                { value: "all", label: "All" },
              ]}
            />
          </CfgRow>
          <CfgRow name="ligatures" comment="Combine character pairs like != and => into single glyphs. Needs a font that supports them.">
            <CfgBool value={p.editorLigatures} onChange={(v) => setPrefs({ editorLigatures: v })} />
          </CfgRow>
          <CfgRow name="bracketColors" comment="Colour matching bracket pairs so nesting is easier to follow.">
            <CfgBool value={p.editorBracketColors} onChange={(v) => setPrefs({ editorBracketColors: v })} />
          </CfgRow>
          <CfgRow name="smoothScroll" comment="Animate scrolling instead of jumping.">
            <CfgBool value={p.editorSmoothScroll} onChange={(v) => setPrefs({ editorSmoothScroll: v })} />
          </CfgRow>
          <CfgRow name="formatOnPaste" comment="Reindent pasted code to match the surrounding file.">
            <CfgBool value={p.editorFormatOnPaste} onChange={(v) => setPrefs({ editorFormatOnPaste: v })} />
          </CfgRow>
        </div>
      </details>
      <CfgBlank />

      <CfgSection name="explorer" />
      <CfgRow name="showHiddenFiles" comment="Include dot-prefixed files in the tree.">
        <CfgBool value={p.showHidden} onChange={(v) => setPrefs({ showHidden: v })} />
      </CfgRow>
      <CfgRow name="notesDirectory" comment="Leave empty to use ~/.husk/notes/">
        <CfgText value={p.notesDirectory} onChange={(notesDirectory) => setPrefs({ notesDirectory })} placeholder="~/.husk/notes" />
      </CfgRow>
      </SettingsSplit>}

      {section === "general" && <>
      <CfgSection name="workflows" />
      <CfgRow
        name="suggestRepeatedRoutines"
        comment="Notice repeated successful command sequences in the local Timeline and offer a new workflow—or a reviewed update when an existing workflow keeps gaining steps. If Timeline recording is off for a workspace, Glyph does not learn routines there. Terminal output, files, and separate environment state are not analysed; credential-bearing commands are redacted."
      >
        <CfgBool
          value={p.workflowSuggestionsEnabled}
          onChange={(workflowSuggestionsEnabled) => {
            setPrefs({ workflowSuggestionsEnabled });
            if (!workflowSuggestionsEnabled) {
              void import("../../workflows/suggestions").then(({ clearWorkflowSuggestions }) => clearWorkflowSuggestions());
            }
          }}
        />
      </CfgRow>
        <CfgRow
          name="ignoredRoutines"
          comment={p.workflowSuggestionDismissals.length ? `${p.workflowSuggestionDismissals.length} routine${p.workflowSuggestionDismissals.length === 1 ? "" : "s"} will not be suggested again.` : "No routines are currently ignored."}
        >
          <CfgAct disabled={!p.workflowSuggestionDismissals.length} onClick={() => setPrefs({ workflowSuggestionDismissals: [] })}>Clear ignored</CfgAct>
        </CfgRow>
      <CfgBlank />
      </>}

      {section === "terminal" && <SettingsSplit
        asideFirst
        asideLabel="Terminal preview"
        aside={<SettingsPreviewBoundary><Suspense fallback={<SettingsPanelPending />}><TerminalPreview prefs={p} /></Suspense></SettingsPreviewBoundary>}
      >
      <CfgRow name="welcomeBanner" comment="A small welcome using your profile name (or GLYPH) in fresh local terminals: only the first one each launch, every new pane, or never. It stays until you clear the terminal or output fills the screen; restored sessions and SSH logins are excluded, and no commands or shell probes are run.">
        <CfgEnum<TerminalWelcomeScope>
          value={p.terminalWelcomeScope}
          onChange={(terminalWelcomeScope) => setPrefs({ terminalWelcomeScope })}
          options={[{ value: "first", label: "First pane" }, { value: "every", label: "Every pane" }, { value: "off", label: "Off" }]}
        />
      </CfgRow>
      <CfgRow name="suggestions" searchId="terminal.suggestions" comment="Glyph suggests matching commands as you type: your saved commands, this terminal and your shell history, then Command Composer completions. Tab inserts a suggestion for you to review; Enter always runs exactly what you typed. zsh-autosuggestions stays paused in Glyph terminals either way, because it can recall old commands into the prompt when a pane is focused or resized. Your shell configuration is not changed.">
        <CfgEnum<TerminalSuggestions>
          value={p.terminalSuggestions}
          onChange={(terminalSuggestions) => setPrefs({ terminalSuggestions })}
          options={[{ value: "glyph", label: "Glyph" }, { value: "off", label: "Off" }]}
        />
      </CfgRow>
      {p.terminalSuggestions === "glyph" && <>
      <CfgRow name="commandSpecs" searchId="terminal.commandSpecs" comment="Command Composer: complete subcommands and flags for git, docker, kubectl, ssh, npm, pnpm and cargo from specifications built into Glyph. Works offline; nothing is run to produce a suggestion.">
        <CfgBool value={p.terminalCommandSpecs} onChange={(v) => setPrefs({ terminalCommandSpecs: v })} />
      </CfgRow>
      <CfgRow name="savedCommands" searchId="terminal.savedSuggestions" comment="Offer your single-step saved commands (Workflows) when what you type matches them.">
        <CfgBool value={p.terminalSavedSuggestions} onChange={(v) => setPrefs({ terminalSavedSuggestions: v })} />
      </CfgRow>
      </>}
      <CfgRow name="closedTerminals" searchId="terminal.closedTerminalRetention" comment="After you close a terminal, its shell keeps running in the background for this long so Cmd/Ctrl+Shift+T or Undo can bring it back exactly as it was. Up to 3 closed terminals are kept running; the oldest is ended first. After that, reopening starts a new shell in the same folder. Nothing is replayed and nothing reconnects. End them early with End closed terminals now in the Command Center.">
        <CfgEnum<ClosedTerminalRetention>
          value={p.closedTerminalRetention}
          onChange={(closedTerminalRetention) => setPrefs({ closedTerminalRetention })}
          options={[{ value: "off", label: "End immediately" }, { value: "30s", label: "30 seconds" }, { value: "2m", label: "2 minutes" }, { value: "10m", label: "10 minutes" }]}
        />
      </CfgRow>
      <CfgRow name="closeUndo" searchId="terminal.closedTerminalUndo" comment="Show a notification with Undo after closing a terminal.">
        <CfgBool value={p.closedTerminalUndo} onChange={(v) => setPrefs({ closedTerminalUndo: v })} />
      </CfgRow>
      <CfgRow name="cursorBlink" searchId="terminal.cursorBlink" comment="Blink the terminal cursor.">
        <CfgBool value={p.cursorBlink} onChange={(v) => setPrefs({ cursorBlink: v })} />
      </CfgRow>
      <CfgRow name="fontSize" searchId="terminal.fontSize" comment="Terminal text size, in pixels.">
        <CfgEnum<number>
          value={p.terminalFontSize}
          onChange={(terminalFontSize) => setPrefs({ terminalFontSize })}
          options={px([11, 12, 13, 14, 16, 18])}
        />
      </CfgRow>
      <CfgRow name="lineHeight" searchId="terminal.lineHeight" comment="Space between terminal rows. Precision uses spacious rows; choose compact to fit more log output.">
        <CfgEnum<number>
          value={p.terminalLineHeight}
          onChange={(terminalLineHeight) => setPrefs({ terminalLineHeight })}
          options={[
            { value: 1, label: "Compact · 1.0" },
            { value: 1.25, label: "Comfortable · 1.25" },
            { value: 1.5, label: "Relaxed · 1.5" },
            { value: 1.6, label: "Precision · 1.6" },
            { value: 2, label: "Double · 2.0" },
          ]}
        />
      </CfgRow>
      <CfgRow name="fontFamily" comment="Terminal typeface. Ligature support varies by font.">
        <CfgEnum<FontFamilyId>
          value={p.fontFamily}
          onChange={(fontFamily) => setPrefs({ fontFamily })}
          options={fontOptions}
        />
      </CfgRow>
      <CfgRow name="typographyAndCursor" searchId="terminal.studio" comment="Letter spacing, padding, cursor colour and the ANSI palette, with a live terminal preview before you apply.">
        <CfgAct onClick={() => openSettingsArea("appearance", "appearance.Letter spacing")}>Open Appearance Studio</CfgAct>
      </CfgRow>
        <CfgRow name="errorAssist" comment={p.aiEnabled ? "Show an Explain toast when a command fails." : "Enable AI in AI → Models to explain failed commands."}>
          <CfgBool
            value={p.terminalAiErrorAssist}
            disabled={!p.aiEnabled}
            onChange={(v) => setPrefs({ terminalAiErrorAssist: v })}
          />
        </CfgRow>
      <details className="settings-advanced-group">
        <summary><span>Advanced terminal</span><small>Font weight, scrollback, and cursor styling</small></summary>
        <div className="settings-advanced-group-content">
          <CfgRow name="boldFont" comment="Draw all terminal text bold. Bold output goes heavier still, so it stays distinct.">
            <CfgBool
              value={p.terminalBoldFont}
              onChange={(terminalBoldFont) => setPrefs({ terminalBoldFont })}
            />
          </CfgRow>
          <CfgRow name="scrollback" comment="In-memory lines kept while a terminal is open. Separate from the saved terminal history limits.">
            <CfgEnum<number>
              value={p.terminalScrollback}
              onChange={(terminalScrollback) => setPrefs({ terminalScrollback })}
              options={[1000, 5000, 10000, 50000].map((n) => ({
                value: n,
                label: `${n.toLocaleString()} lines`,
              }))}
            />
          </CfgRow>
          <CfgRow name="cursorStyle" searchId="terminal.cursorStyle" comment="Shape of the terminal cursor.">
            <CfgEnum<TerminalCursorStyle>
              value={p.terminalCursorStyle}
              onChange={(terminalCursorStyle) => setPrefs({ terminalCursorStyle })}
              options={[
                { value: "block", label: "Block" },
                { value: "bar", label: "Bar" },
                { value: "underline", label: "Underline" },
              ]}
            />
          </CfgRow>
        </div>
      </details>
      <CfgComment>Saved output, retention, and deletion are managed in Privacy &amp; Data. In-memory scrollback above is independent.</CfgComment>
      </SettingsSplit>}
      <CfgBlank />
      <CfgComment>
        {config.error ? `Changes have not been saved: ${config.error}` : config.path
          ? `Preferences file: ${config.path}` : "Preparing ~/.husk/config.toml…"}
      </CfgComment>
    </ConfigEditor>
  );
}

export function TerminalFile() { return <GeneralFile section="terminal" />; }
export function EditorFile() { return <GeneralFile section="editor" />; }
