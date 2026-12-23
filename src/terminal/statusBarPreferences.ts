import { useSyncExternalStore } from "react";
import { STATUS_TOOLS, canonicalStatusToolId, isCommandToolId, type StatusTool, type CommandToolId } from "./statusBarTools";

const KEY = "husk.terminal.statusbar.v1";
export type PinnedStatusTool = StatusTool | CommandToolId;
/** contextual (default): only tools with a known target appear in the bar.
 *  pinned: pinned tools always appear, muted when no target is known.
 *  minimal: entries are icon-only; names and values stay in tooltips. */
export type StatusBarMode = "contextual" | "pinned" | "minimal";
export const STATUS_BAR_MODES: readonly StatusBarMode[] = ["contextual", "pinned", "minimal"];
export type StatusBarPreferences = Readonly<{
  pinned: readonly PinnedStatusTool[];
  machineMetrics: boolean;
  /** Omitted when contextual, so stored defaults keep their original shape. */
  mode?: StatusBarMode;
  /** Pins that replace the global pins inside one workspace (by root path).
   *  Display choices only: no credentials, hosts, commands or targets. */
  workspaces?: Readonly<Record<string, readonly PinnedStatusTool[]>>;
}>;
const DEFAULTS: StatusBarPreferences = { pinned: [], machineMetrics: false };
const MAX_WORKSPACES = 32;

/* Pins keep the person's order (custom pin ordering, approved 2026-12-23).
   Pins saved before that were stored already in catalogue order, so they read
   back unchanged. Unknown ids drop, legacy ids migrate, the first copy wins. */
function parsePins(value: unknown): PinnedStatusTool[] {
  const pins: PinnedStatusTool[] = Array.isArray(value)
    ? value.filter((id: unknown) => isCommandToolId(id) || STATUS_TOOLS.includes(id as StatusTool)).map(canonicalStatusToolId)
    : [];
  return [...new Set(pins)];
}

/** Moves one pin a step earlier (-1) or later (+1) in the bar, in whichever
 *  list is in effect (this workspace's own pins, or the global ones). */
export function withMovedPin(preferences: StatusBarPreferences, workspaceRoot: string | null | undefined, tool: PinnedStatusTool, delta: -1 | 1): StatusBarPreferences {
  const pins = [...effectivePins(preferences, workspaceRoot)];
  const from = pins.indexOf(tool);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= pins.length) return preferences;
  [pins[from], pins[to]] = [pins[to], pins[from]];
  return withPins(preferences, workspaceRoot, pins);
}

const validRoot = (root: string) => root.length > 0 && root.length <= 1024 && !/[\x00-\x1f\x7f]/.test(root)
  && (root.startsWith("/") || /^[A-Za-z]:[\\/]/.test(root));

export function parseStatusBarPreferences(raw: string | null): StatusBarPreferences {
  try {
    const value = JSON.parse(raw ?? "null");
    const mode = STATUS_BAR_MODES.includes(value?.mode) && value.mode !== "contextual" ? value.mode as StatusBarMode : undefined;
    const workspaces = value?.workspaces && typeof value.workspaces === "object" && !Array.isArray(value.workspaces)
      ? Object.entries(value.workspaces as Record<string, unknown>).filter(([root, pins]) => validRoot(root) && Array.isArray(pins))
        .slice(0, MAX_WORKSPACES).map(([root, pins]) => [root, parsePins(pins)] as const)
      : [];
    return {
      pinned: parsePins(value?.pinned),
      machineMetrics: value?.machineMetrics === true,
      ...(mode ? { mode } : {}),
      ...(workspaces.length ? { workspaces: Object.fromEntries(workspaces) } : {}),
    };
  } catch { return DEFAULTS; }
}

/** The pins in effect: a workspace's own pins when it has them, else global. */
export function effectivePins(preferences: StatusBarPreferences, workspaceRoot: string | null | undefined): readonly PinnedStatusTool[] {
  return (workspaceRoot && preferences.workspaces?.[workspaceRoot]) || preferences.pinned;
}

/** Writes pins to the workspace when it has its own pins, else globally. */
export function withPins(preferences: StatusBarPreferences, workspaceRoot: string | null | undefined, pins: readonly PinnedStatusTool[]): StatusBarPreferences {
  if (workspaceRoot && preferences.workspaces?.[workspaceRoot]) {
    return { ...preferences, workspaces: { ...preferences.workspaces, [workspaceRoot]: pins } };
  }
  return { ...preferences, pinned: pins };
}

/** Starts this workspace with a copy of the global pins, or returns it to them. */
export function withWorkspacePins(preferences: StatusBarPreferences, workspaceRoot: string, own: boolean): StatusBarPreferences {
  const workspaces = { ...(preferences.workspaces ?? {}) };
  if (own) workspaces[workspaceRoot] = workspaces[workspaceRoot] ?? preferences.pinned;
  else delete workspaces[workspaceRoot];
  const { workspaces: _previous, ...rest } = preferences;
  return Object.keys(workspaces).length ? { ...rest, workspaces } : rest;
}

let current: StatusBarPreferences;
try { current = parseStatusBarPreferences(localStorage.getItem(KEY)); } catch { current = DEFAULTS; }
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getStatusBarPreferences = () => current;
export function updateStatusBarPreferences(next: StatusBarPreferences): void {
  // Persist display choices only, never commands, hosts or target names.
  current = parseStatusBarPreferences(JSON.stringify(next));
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* Session-only when storage is unavailable. */ }
  for (const listener of listeners) listener();
}
export function useStatusBarPreferences(): StatusBarPreferences {
  return useSyncExternalStore(subscribe, getStatusBarPreferences);
}
