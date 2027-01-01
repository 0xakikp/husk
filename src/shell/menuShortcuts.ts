import { createContext, useContext } from "react";
import { IS_MAC } from "@/lib/platform";
import type { MenuShortcut } from "../components/HuskContextMenu";

/**
 * What the context menus offer for the two app-wide shortcuts.
 *
 * The Command Center opener belongs to App, which owns the palette's state
 * and already hands Home `onOpenCommandCenter`. The menus sit at the ends of
 * long chains (the sidebar views behind SidebarHost, the terminal behind
 * WorkspacePanels and the panes), so the same handler travels by context
 * rather than through every layer. A menu rendered with no provider above
 * it, in a test or on a surface outside the workspace, offers no entry
 * rather than a dead one.
 */
export const CommandCenterContext = createContext<(() => void) | null>(null);

export function useOpenCommandCenter(): (() => void) | null {
  return useContext(CommandCenterContext);
}

/** The Command Center chord as the chrome writes it (AppHeader, Home): ⌘K on macOS, Ctrl+K elsewhere. */
export function commandCenterShortcut(mac = IS_MAC): MenuShortcut {
  return mac ? { label: "⌘K", aria: "Meta+K" } : { label: "Ctrl+K", aria: "Control+K" };
}

/**
 * Recall is Ctrl+R on every platform: terminal/registry.ts binds ctrlKey
 * without metaKey, so macOS has no ⌘R form. (A remote or unverified shell
 * keeps the key as readline's reverse search; a menu entry opens Recall
 * regardless, as the terminal's own menu always has.)
 */
export function historyShortcut(): MenuShortcut {
  return { label: "Ctrl+R", aria: "Control+R" };
}
