import { useCallback, useMemo, useSyncExternalStore } from "react";
import { getTerminalStatus, subscribeTerminalStatus } from "../terminal/statusBarState";
import { subscribeDirty, unsavedKind, type UnsavedKind } from "../editor/dirtyStore";
import { leafIds } from "../terminal/paneUtils";
import type { Pane } from "../terminalPanes";

export type TabIndicator = "running" | UnsavedKind;

export type TabIndicators = {
  /** Terminal tabs with a pane running a command Glyph saw start. */
  running: ReadonlySet<number>;
  /** Open files whose text closing would lose, and why. */
  unsaved: ReadonlyMap<string, UnsavedKind>;
};

/** Words added to a tab's accessible name; the dot itself is hidden from it. */
export const TAB_INDICATOR_WORDS: Record<TabIndicator, string> = {
  running: "running",
  modified: "unsaved changes",
  new: "unsaved new file",
  deleted: "deleted on disk",
};

/** Observed state only. A terminal is running between an observed command
 *  start (OSC 133 C or preexec) and its completion, exactly as the status bar
 *  reads it; an idle shell, and an SSH session's remote shell, are not. A file
 *  is unsaved as the close and quit questions count it. */
export function useTabIndicators(termTabs: readonly { id: number; root: Pane }[], filePaths: readonly string[]): TabIndicators {
  const leafKey = termTabs.map((tab) => `${tab.id}:${leafIds(tab.root).join(",")}`).join(";");
  const fileKey = filePaths.join("\n");
  // Keyed by content, so a re-render with the same tabs keeps one subscription.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tabs = useMemo(() => termTabs.map((tab) => ({ id: tab.id, leaves: leafIds(tab.root) })), [leafKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const files = useMemo(() => [...filePaths], [fileKey]);
  const subscribe = useCallback((listener: () => void) => {
    const stops: (() => unknown)[] = [subscribeDirty(listener)];
    for (const tab of tabs) for (const leaf of tab.leaves) stops.push(subscribeTerminalStatus(leaf, listener));
    return () => { for (const stop of stops) stop(); };
  }, [tabs]);
  const read = useCallback(() => {
    const running = tabs.filter((tab) => tab.leaves.some((leaf) => getTerminalStatus(leaf)?.startedAt != null)).map((tab) => tab.id);
    const unsaved = files.flatMap((path) => {
      const kind = unsavedKind(path);
      return kind ? [`${kind}\t${path}`] : [];
    });
    // A string, so an unchanged state is the same snapshot.
    return [running.join(","), ...unsaved].join("\n");
  }, [tabs, files]);
  const snapshot = useSyncExternalStore(subscribe, read, read);
  return useMemo(() => {
    const [running, ...unsaved] = snapshot.split("\n");
    return {
      running: new Set(running ? running.split(",").map(Number) : []),
      unsaved: new Map(unsaved.map((line) => {
        const tab = line.indexOf("\t");
        return [line.slice(tab + 1), line.slice(0, tab) as UnsavedKind];
      })),
    };
  }, [snapshot]);
}
