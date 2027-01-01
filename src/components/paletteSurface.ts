/** Shared Precision surfaces for launcher-reachable utility panels.
 * Opaque token-based surfaces work in graphite, pitch-black, and light. */
export const PALETTE_SURFACE =
  "w-full max-w-[520px] overflow-hidden rounded-[var(--glyph-search-radius,16px)] border border-border bg-background shadow-[var(--elev-2)]";

export const PALETTE_BACKDROP =
  "fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[12vh]";

/** Utilities use a focus border; the launcher supplies its flush header. */
export const PALETTE_CAPSULE =
  "command-capsule group relative flex h-11 items-center gap-2 rounded-md border border-border bg-input px-2.5 focus-within:border-ring";

export const PALETTE_INPUT =
  "h-full w-full min-w-0 border-0 bg-transparent text-[14px] text-foreground caret-primary outline-none ring-0 shadow-none placeholder:text-muted-foreground focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50";

/** The Esc hint in a search header. The keycap itself is the shared one
 * (glyph.css), so every dialog shows the same key. */
export const PALETTE_ESC = "pointer-events-none shrink-0";

export const PALETTE_HEADING =
  "px-2 py-1 text-[10px] font-medium tracking-[0.06em] text-muted-foreground uppercase";

export const PALETTE_ROW =
  "group/palette-row relative flex w-full min-w-0 cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground outline-hidden select-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-1 focus-visible:outline-ring";

export const PALETTE_CHIP =
  "ml-auto inline-flex shrink-0 items-center rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors group-hover/palette-row:text-foreground";

export const PALETTE_FOOTER =
  "flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground";
