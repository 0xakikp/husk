/* Side-by-side Ask Glyph width.
 *
 * Auto adapts to the row the chat shares with the terminal: the row already
 * excludes the explorer and any other column, so window width, explorer
 * visibility and dock side are accounted for by measuring it. It follows CORE's
 * clamp(410px, 39vw, 680px) (about 500 px in a 1280 px window), then yields. The terminal always keeps
 * a usable minimum, more when it is split into columns; when the chat cannot
 * fit beside that, it becomes a dedicated full-width chat over the row.
 * A manual width is kept as saved and only narrowed when the row cannot hold it.
 */

export const CHAT_MIN_WIDTH = 280;
export const CHAT_MAX_WIDTH = 620;
/* CORE (design/native/style.css `.paired .chat`): clamp(410px, 39vw, 680px). */
export const AUTO_MIN_WIDTH = 410;
export const AUTO_MAX_WIDTH = 680;
export const AUTO_RATIO = 0.39;
export const TERMINAL_MIN_WIDTH = 480;
export const TERMINAL_COLUMN_MIN_WIDTH = 200;

export type ChatWidthMode = "auto" | "manual";
export type ChatLayout = { layout: "side" | "overlay"; width: number };

export function terminalMinimum(columns: number): number {
  return Math.max(TERMINAL_MIN_WIDTH, Math.max(1, Math.floor(columns)) * TERMINAL_COLUMN_MIN_WIDTH);
}

/** `viewportWidth` is the window width CORE's 39vw refers to; the row is what
 *  is actually available beside the explorer and any other column. */
export function chatLayout(input: { rowWidth: number; viewportWidth?: number; columns: number; mode: ChatWidthMode; manualWidth: number }): ChatLayout {
  const row = Math.max(0, Math.floor(input.rowWidth));
  const room = row - terminalMinimum(input.columns);
  if (room < CHAT_MIN_WIDTH) return { layout: "overlay", width: row };
  const wanted = input.mode === "manual"
    ? Math.min(CHAT_MAX_WIDTH, Math.max(CHAT_MIN_WIDTH, Math.round(input.manualWidth)))
    : Math.min(AUTO_MAX_WIDTH, Math.max(AUTO_MIN_WIDTH, Math.round((input.viewportWidth ?? row) * AUTO_RATIO)));
  return { layout: "side", width: Math.max(CHAT_MIN_WIDTH, Math.min(wanted, room)) };
}

/** Terminal columns side by side in a row: panes whose left edges differ. */
export function countTerminalColumns(row: Element | null, exclude?: Element | null): number {
  if (!row) return 1;
  const lefts = new Set<number>();
  for (const pane of row.querySelectorAll<HTMLElement>(".pane-leaf")) {
    if (exclude?.contains(pane)) continue;
    const rect = pane.getBoundingClientRect();
    if (rect.width > 0) lefts.add(Math.round(rect.left));
  }
  return Math.max(1, lefts.size);
}
