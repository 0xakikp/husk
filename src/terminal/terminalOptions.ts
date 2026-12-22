import type { Prefs } from "../settings/preferences";
import { fontStack } from "../styles/fonts";
import { buildTerminalTheme } from "../styles/terminalTheme";

/** xterm options for a set of preferences. Live sessions and the Appearance
 * Studio preview use this one builder, so the preview cannot drift from what
 * a terminal will render after Apply. Pure: no terminal, PTY or DOM access. */
export function terminalOptionsFor(p: Prefs) {
  const theme = buildTerminalTheme(p.terminalTheme, p.theme === "dark", p.background.enabled, p.accentColor, p.darkTheme);
  return {
    fontFamily: fontStack(p.fontFamily),
    fontSize: p.terminalFontSize,
    lineHeight: p.terminalLineHeight,
    letterSpacing: p.terminalLetterSpacing,
    /* Bold everything, and push what the program already bolds one step
       further, so SGR-bold text stays distinguishable instead of collapsing
       into the surrounding weight. */
    fontWeight: p.terminalBoldFont ? ("bold" as const) : ("normal" as const),
    fontWeightBold: p.terminalBoldFont ? ("900" as const) : ("bold" as const),
    cursorBlink: p.cursorBlink,
    cursorStyle: p.terminalCursorStyle,
    scrollback: p.terminalScrollback,
    allowProposedApi: true,
    allowTransparency: true,
    theme: p.terminalCursorColor ? { ...theme, cursor: p.terminalCursorColor } : theme,
  };
}
