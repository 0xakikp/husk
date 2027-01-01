import type { Prefs } from "../preferences";
import { FONT_FAMILIES } from "../../styles/fonts";
import { SettingsFacts, SettingsPanel } from "../config/layout";
import { StudioTerminal } from "./StudioTerminal";
import { stagePadding } from "./stagePadding";
import "./studio.css";

const CURSOR_LABEL = { block: "Block", bar: "Bar", underline: "Underline" } as const;

/** Settings → Terminal: the Studio's real xterm, fed the saved preferences.
 *  Every control on the page applies at once, so the preview follows it
 *  immediately. Synthetic sample bytes only: no PTY, no input, no command. */
export function TerminalPreview({ prefs }: { prefs: Prefs }) {
  const font = FONT_FAMILIES[prefs.fontFamily]?.name ?? prefs.fontFamily;
  return (
    <SettingsPanel
      title="Live preview"
      detail={`${font} · ${prefs.terminalFontSize}px · line height ${prefs.terminalLineHeight}`}
      caption="Sample output drawn with the options new terminals receive. It has no shell and runs nothing."
    >
      <figure className="settings-stage settings-terminal-stage">
        <div className="settings-stage-bar" aria-hidden="true"><span>zsh</span><small>~/fixture-app</small></div>
        <StudioTerminal prefs={prefs} padding={stagePadding(prefs)} />
      </figure>
      <SettingsFacts
        label="Terminal text"
        facts={[
          { label: "Cursor", value: `${CURSOR_LABEL[prefs.terminalCursorStyle] ?? prefs.terminalCursorStyle}${prefs.cursorBlink ? ", blinking" : ", steady"}` },
          { label: "Weight", value: prefs.terminalBoldFont ? "Bold" : "Regular" },
          { label: "Scrollback", value: `${prefs.terminalScrollback.toLocaleString()} lines in memory` },
        ]}
      />
    </SettingsPanel>
  );
}
