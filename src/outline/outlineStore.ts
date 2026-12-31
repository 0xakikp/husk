import { useSyncExternalStore } from "react";
import { CHAT_MIN_WIDTH, terminalMinimum } from "../terminal/chatWidth";

/* Session outline (CORE `.outline`): whether it is wanted, how wide it is, and
   where the panel last placed itself. Only these two preferences persist; the
   commands, files and summaries it shows are read live from the terminal and
   Git and are never stored. */

export const OUTLINE_MIN_WIDTH = 240;
export const OUTLINE_MAX_WIDTH = 420;
/* CORE: clamp(243px, 21vw, 320px), about 288 px beside a 1280 px window. */
export const OUTLINE_DEFAULT_WIDTH = 288;

const OPEN_KEY = "husk.sessionOutline.open";
const WIDTH_KEY = "husk.sessionOutline.width";

/** shown: beside the terminal. yield: the Ask Glyph side chat holds the same
 *  column. narrow: the terminal would lose its minimum width. focus: Focus
 *  Mode hides all workspace chrome. away: another tab kind is showing. */
export type OutlinePlacement = "shown" | "yield" | "narrow" | "focus" | "away" | "closed";

export function clampOutlineWidth(width: number): number {
  if (!Number.isFinite(width)) return OUTLINE_DEFAULT_WIDTH;
  return Math.round(Math.min(OUTLINE_MAX_WIDTH, Math.max(OUTLINE_MIN_WIDTH, width)));
}

type OutlineLayoutInput = {
  open: boolean;
  viewActive: boolean;
  focusMode: boolean;
  composerOpen: boolean;
  composerDock: "left" | "right";
  /** Everything the terminal row and the outline share. */
  frameWidth: number;
  /** The saved width. */
  outlineWidth: number;
  columns?: number;
};

/** Where the outline goes and how wide it is drawn. `width` is the saved
 *  width, narrowed while the frame cannot hold it; `maxWidth` is the most
 *  a resize may take now. */
export type OutlineLayout = Readonly<{ placement: OutlinePlacement; width: number; maxWidth: number }>;

/** One right column: the outline and a right-docked Ask Glyph chat never
 *  stand side by side. The terminal keeps the same minimum the chat keeps for
 *  it (chatWidth.ts), and a left-docked chat keeps its own minimum. In a
 *  narrower frame the outline gives up width first, down to its minimum, and
 *  only then steps aside; its saved width returns when the room does. */
export function outlineLayout(input: OutlineLayoutInput): OutlineLayout {
  const saved = clampOutlineWidth(input.outlineWidth);
  const aside = (placement: OutlinePlacement): OutlineLayout => ({ placement, width: saved, maxWidth: OUTLINE_MAX_WIDTH });
  if (!input.open) return aside("closed");
  if (input.focusMode) return aside("focus");
  if (!input.viewActive) return aside("away");
  if (input.composerOpen && input.composerDock === "right") return aside("yield");
  // Before the frame is measured, do not claim there is room.
  if (!(input.frameWidth > 0)) return aside("narrow");
  const beside = input.composerOpen ? CHAT_MIN_WIDTH : 0;
  const room = Math.floor(input.frameWidth - terminalMinimum(input.columns ?? 1) - beside);
  if (room < OUTLINE_MIN_WIDTH) return aside("narrow");
  const maxWidth = Math.min(OUTLINE_MAX_WIDTH, room);
  return { placement: "shown", width: Math.min(saved, maxWidth), maxWidth };
}

export function outlinePlacement(input: OutlineLayoutInput): OutlinePlacement {
  return outlineLayout(input).placement;
}

function readOpen(): boolean {
  try { return localStorage.getItem(OPEN_KEY) === "1"; } catch { return false; }
}

function readWidth(): number {
  try {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    return saved ? clampOutlineWidth(saved) : OUTLINE_DEFAULT_WIDTH;
  } catch { return OUTLINE_DEFAULT_WIDTH; }
}

type OutlineState = Readonly<{
  open: boolean;
  width: number;
  placement: OutlinePlacement;
  /** Increments on each explicit request to show the outline. */
  request: number;
}>;

let state: OutlineState = { open: readOpen(), width: readWidth(), placement: "closed", request: 0 };
const listeners = new Set<() => void>();

function update(patch: Partial<OutlineState>): void {
  const next = { ...state, ...patch };
  if ((Object.keys(patch) as (keyof OutlineState)[]).every((key) => state[key] === next[key])) return;
  state = next;
  for (const listener of listeners) listener();
}

function persist(key: string, value: string): void {
  // In memory only when storage is unavailable; nothing else depends on it.
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

export function subscribeSessionOutline(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getSessionOutline(): OutlineState {
  return state;
}

export function useSessionOutline(): OutlineState {
  return useSyncExternalStore(subscribeSessionOutline, getSessionOutline);
}

/** Whether the panel is wanted, for the layout that mounts it; a width
 *  change during a drag does not re-render that layout. */
export function useSessionOutlineOpen(): boolean {
  return useSyncExternalStore(subscribeSessionOutline, () => state.open);
}

/** Pressed state for the tab bar's Session outline button: true only while
 *  the panel is actually beside the terminal. */
export function useSessionOutlineShown(): boolean {
  return useSyncExternalStore(subscribeSessionOutline, () => state.placement === "shown");
}

/** Ask to show the outline. The panel answers it: it ends Focus Mode and
 *  takes the right column back from a right-docked Ask Glyph chat. */
export function showSessionOutline(): void {
  persist(OPEN_KEY, "1");
  update({ open: true, request: state.request + 1 });
}

export function closeSessionOutline(): void {
  persist(OPEN_KEY, "0");
  update({ open: false });
}

/** The tab bar and Command Center action: hide a showing outline, otherwise
 *  bring it forward (opening it if it was closed). */
export function toggleSessionOutline(): void {
  if (state.open && state.placement === "shown") closeSessionOutline();
  else showSessionOutline();
}

export function setSessionOutlineWidth(width: number, save = true): void {
  const next = clampOutlineWidth(width);
  if (save) persist(WIDTH_KEY, String(next));
  update({ width: next });
}

export function reportSessionOutlinePlacement(placement: OutlinePlacement): void {
  update({ placement });
}

/* The request that mounted the panel is answered by that panel, so the last
   one answered lives here rather than in the component. */
let answeredRequest = 0;

/** True once for each new request to show the outline. */
export function takeSessionOutlineRequest(): boolean {
  if (state.request === answeredRequest) return false;
  answeredRequest = state.request;
  return true;
}

/** Tests only. */
export function resetSessionOutlineForTests(): void {
  state = { open: readOpen(), width: readWidth(), placement: "closed", request: 0 };
  answeredRequest = 0;
  for (const listener of listeners) listener();
}
