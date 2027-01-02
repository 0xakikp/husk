import { useSyncExternalStore } from "react";
import { countTerminalColumns, terminalMinimum } from "../terminal/chatWidth";
import { toast } from "../toast";
import { RAIL_LABELS_WIDTH, RAIL_WIDTH } from "./railGeometry";

/* Navigation labels: the rail's optional expansion, a user choice that is off
   by default and remembered in one UI-state key. Showing them widens the card
   by a fixed amount, never on hover, and only while the terminal keeps its
   minimum width beside it; the compact overlay never expands. SidebarHost
   measures that room and reports it here, so the rail's toggle and the
   Command Center read one answer. */

const LABELS_KEY = "husk.sidebar.labels";
/** What showing the labels adds to the card's width. */
export const RAIL_LABELS_EXTRA = RAIL_LABELS_WIDTH - RAIL_WIDTH;

/** fits: the terminal keeps its minimum with the labels shown. narrow: it
 *  would not. compact: the overlay layout, which never expands. */
export type RailLabelsRoom = "fits" | "narrow" | "compact";

export type RailLabels = Readonly<{
  /** The user's choice, as stored. */
  wanted: boolean;
  room: RailLabelsRoom;
  /** Drawn now: wanted, with room. Where the room is gone the choice waits,
   *  and the labels return with the room. */
  shown: boolean;
}>;

function readWanted(): boolean {
  try { return localStorage.getItem(LABELS_KEY) === "1"; } catch { return false; }
}

// Until SidebarHost has measured, the labels do not claim there is room.
let state: RailLabels = { wanted: readWanted(), room: "narrow", shown: false };
const listeners = new Set<() => void>();

function update(wanted: boolean, room: RailLabelsRoom): void {
  if (state.wanted === wanted && state.room === room) return;
  state = { wanted, room, shown: wanted && room === "fits" };
  for (const listener of listeners) listener();
}

export function subscribeRailLabels(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getRailLabels(): RailLabels {
  return state;
}

export function useRailLabels(): RailLabels {
  return useSyncExternalStore(subscribeRailLabels, getRailLabels);
}

/** SidebarHost's answer: whether the labels fit beside the terminal now. */
export function reportRailLabelsRoom(room: RailLabelsRoom): void {
  update(state.wanted, room);
}

/** Whether the terminal keeps its minimum (chatWidth.ts, more when it is
 *  split into columns) with the labels shown, measured on the workspace's
 *  well: the card takes its extra width from the well. While the labels show,
 *  the well has already given it. A chat docked beside the terminal and the
 *  contextual panel yield to the terminal as they do when the window narrows. */
export function railLabelsRoom(well: HTMLElement | null, shown: boolean): RailLabelsRoom {
  // Before the well is measured, do not claim there is room.
  if (!well || !(well.clientWidth > 0)) return "narrow";
  const columns = countTerminalColumns(well.querySelector(".precision-surface-row"));
  return well.clientWidth - (shown ? 0 : RAIL_LABELS_EXTRA) >= terminalMinimum(columns) ? "fits" : "narrow";
}

function setWanted(wanted: boolean): void {
  // In memory only when storage is unavailable; nothing else depends on it.
  try { localStorage.setItem(LABELS_KEY, wanted ? "1" : "0"); } catch { /* storage unavailable */ }
  update(wanted, state.room);
}

/** Show or hide the labels: the rail's toggle and the Command Center.
 *  Showing them where they do not fit is refused with the narrow-window
 *  notice and changes nothing. Returns whether the rail changed. */
export function toggleRailLabels(): boolean {
  if (state.shown) {
    setWanted(false);
    return true;
  }
  if (state.room !== "fits") {
    toast({
      title: "No room for navigation labels",
      message: state.room === "compact"
        ? "The rail keeps to its icons in a window this narrow. Widen the window to show labels beside them."
        : "The terminal needs its minimum width. Widen the window or hide the sidebar to show labels beside the icons.",
      variant: "info",
    });
    return false;
  }
  setWanted(true);
  return true;
}
