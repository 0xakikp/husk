import type { Pane } from "../terminalPanes";

export type FocusTab = { id: number; root: Pane; focused: number; maximized?: boolean };
export type FocusRestore = { sidebar: boolean; maximizedTab: number | null };

/** What entering Focus changes: close the sidebar and maximize the focused
 *  pane of a split tab that is not already maximized. */
export function enterFocus(tab: FocusTab | undefined, sidebarOpen: boolean): { restore: FocusRestore; maximize: FocusTab | null } {
  const maximize = tab && tab.root.kind === "split" && !tab.maximized ? tab : null;
  return { restore: { sidebar: sidebarOpen, maximizedTab: maximize?.id ?? null }, maximize };
}

/** What Restore undoes: only the maximize Focus applied (if that tab is still
 *  maximized) and the sidebar only if it was open before. */
export function leaveFocus(restore: FocusRestore | null, tabs: readonly FocusTab[]): { unmaximize: FocusTab | null; reopenSidebar: boolean } {
  const tab = restore?.maximizedTab == null ? undefined : tabs.find((t) => t.id === restore.maximizedTab);
  return { unmaximize: tab?.maximized ? tab : null, reopenSidebar: !!restore?.sidebar };
}
