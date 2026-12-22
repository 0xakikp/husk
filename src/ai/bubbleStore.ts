/** External requests target the active composer; the old floating bubble
 * implementation has been retired. Preserve its open alias for callers. */

export function openBubble(text?: string): void {
  // Floating bubble is retired; redirect to inline composer.
  openComposer(text);
}

/* ── Composer toggle requests ── */

const composerToggleFns: Array<() => void> = [];
/** attachTerminal: attach the focused terminal's output for review, through
 *  the composer's own attach path and its workspace and host checks. */
export type ComposerOpenOptions = { attachTerminal?: boolean };
const composerOpenFns: Array<(text?: string, options?: ComposerOpenOptions) => void> = [];

export function registerComposerToggle(fn: () => void): () => void {
  composerToggleFns.push(fn);
  return () => {
    const idx = composerToggleFns.indexOf(fn);
    if (idx >= 0) composerToggleFns.splice(idx, 1);
  };
}

export function registerComposerOpen(fn: (text?: string, options?: ComposerOpenOptions) => void): () => void {
  composerOpenFns.push(fn);
  return () => {
    const idx = composerOpenFns.indexOf(fn);
    if (idx >= 0) composerOpenFns.splice(idx, 1);
  };
}

export function toggleComposer(): void {
  composerToggleFns.forEach((fn) => fn());
}

/* ── Composer send requests ── */

const composerSendFns: Array<(text: string) => void> = [];

export function registerComposerSend(fn: (text: string) => void): () => void {
  composerSendFns.push(fn);
  return () => {
    const idx = composerSendFns.indexOf(fn);
    if (idx >= 0) composerSendFns.splice(idx, 1);
  };
}

export function sendToComposer(text: string): void {
  composerSendFns.forEach((fn) => fn(text));
}

export function openComposer(text?: string, options?: ComposerOpenOptions): void {
  composerOpenFns.forEach((fn) => fn(text, options));
}

/** Ask about a pane: the caller focuses that pane first, then this opens
 *  Ask Glyph with the pane's output attached for review before sending. */
export function askAboutFocusedTerminal(): void {
  openComposer(undefined, { attachTerminal: true });
}

/* ── Docked composer visibility (terminal composer only) ──
   The title bar's Side by side control mirrors whether the terminal's docked
   Ask Glyph composer is open; toggleComposer() remains the only way to change
   it, so the shortcut, palette and title bar all drive the same state. */

let composerOpen = false;
const composerOpenListeners = new Set<() => void>();

export function reportComposerOpen(open: boolean): void {
  if (composerOpen === open) return;
  composerOpen = open;
  composerOpenListeners.forEach((fn) => fn());
}

export function isComposerOpen(): boolean {
  return composerOpen;
}

export function subscribeComposerOpen(fn: () => void): () => void {
  composerOpenListeners.add(fn);
  return () => { composerOpenListeners.delete(fn); };
}
