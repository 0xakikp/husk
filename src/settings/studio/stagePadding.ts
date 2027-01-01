import type { Prefs } from "../preferences";

/** Horizontal terminal inset for a preview stage: a single pane's automatic
 *  inset (App.css .terminal-host-wrap) or the custom value. Kept apart from
 *  StudioTerminal so a stage can size itself without loading xterm. */
export function stagePadding(p: Pick<Prefs, "terminalPaddingMode" | "terminalPadding">): string {
  return p.terminalPaddingMode === "custom" ? `14px ${p.terminalPadding}px 10px` : "14px 24px 10px";
}
