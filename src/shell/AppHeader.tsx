import { cn } from "@/lib/utils";
import { IS_MAC, USE_CUSTOM_WINDOW_CONTROLS } from "@/lib/platform";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  FolderTreeIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { useSyncExternalStore } from "react";
import { isComposerOpen, subscribeComposerOpen, toggleComposer } from "../ai/bubbleStore";
import { BRAND } from "../brand/brand";
import { GlyphLockup, GlyphMark } from "../brand/GlyphLogo";
import { useWorkspaceRoot } from "../workspace/store";
import type { ActiveKind } from "./types";
import "./AppHeader.css";

export function WindowControls() {
  const minimize = () => {
    import("@tauri-apps/api/window")
      .then((m) => m.getCurrentWindow().minimize())
      .catch(() => {});
  };
  const maximize = () => {
    import("@tauri-apps/api/window")
      .then(async (m) => {
        const w = m.getCurrentWindow();
        const maximized = await w.isMaximized();
        if (maximized) w.unmaximize(); else w.maximize();
      })
      .catch(() => {});
  };
  const close = () => {
    import("@tauri-apps/api/window")
      .then((m) => m.getCurrentWindow().close())
      .catch(() => {});
  };

  return (
    <div className="husk-window-controls">
      <button type="button" onClick={minimize} aria-label="Minimize">
        <svg width="10" height="1" viewBox="0 0 10 1" fill="currentColor"><rect width="10" height="1" /></svg>
      </button>
      <button type="button" onClick={maximize} aria-label="Maximize">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1"><rect x="0.5" y="0.5" width="9" height="9" rx="1" /></svg>
      </button>
      <button type="button" className="husk-window-close" onClick={close} aria-label="Close window">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M1 1l8 8M9 1L1 9" /></svg>
      </button>
    </div>
  );
}

/** The breadcrumb's second segment: what the work area is showing. */
export function headerContext(activeKind: ActiveKind, activeFile: string | null, remoteHost: string | null): string {
  switch (activeKind) {
    case "file": return activeFile?.split(/[\\/]/).filter(Boolean).pop() || "Editor";
    case "ai": return BRAND.ask;
    case "settings": return "Settings";
    case "git-graph": return "Git graph";
    case "issues": return "Issues";
    case "pull-requests": return "Pull requests";
    case "sftp": return "SFTP";
    case "web": return "Preview";
    case "home": return "Home";
    default: return remoteHost ? remoteHost : "Local workspace";
  }
}

/* CORE title bar: brand, sidebar toggle and a workspace / context breadcrumb
   on the left; Jump to…, Ask Glyph and the Side by side pairing on the right.
   Settings lives at the foot of the rail. */
export function AppHeader({
  onOpenSearch,
  onOpenAi,
  aiEnabled,
  activeKind,
  sidebarOpen,
  onToggleSidebar,
  context,
}: {
  onOpenSearch: () => void;
  onOpenAi: () => void;
  aiEnabled: boolean;
  activeKind: ActiveKind;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  context: string;
}) {
  const workspace = useWorkspaceRoot();
  const workspaceName = workspace.split(/[\\/]/).filter(Boolean).pop() || workspace || BRAND.name;
  const paired = useSyncExternalStore(subscribeComposerOpen, isComposerOpen);

  return (
    <header
      data-tauri-drag-region
      className={cn("husk-app-header", IS_MAC && "husk-app-header-mac")}
    >
      <span className="husk-header-brand" data-tauri-drag-region><GlyphLockup height={22} /></span>
      <button
        type="button"
        className="husk-header-sidebar"
        onClick={onToggleSidebar}
        aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
        aria-expanded={sidebarOpen}
        title={`${sidebarOpen ? "Hide" : "Show"} sidebar (${IS_MAC ? "⌘B" : "Ctrl+B"})`}
      >
        <HugeiconsIcon icon={FolderTreeIcon} size={17} strokeWidth={1.65} />
      </button>
      {/* The workspace has one quiet identity in the window chrome. Keep the
          full path available without taking space away from session tabs. */}
      <nav className="husk-header-crumb" aria-label="Location" data-tauri-drag-region>
        <div className="husk-header-workspace" title={workspace || `${BRAND.name} workspace`} data-tauri-drag-region>
          <span data-tauri-drag-region>{workspaceName}</span>
        </div>
        <span className="husk-header-crumb-separator" aria-hidden="true" data-tauri-drag-region>/</span>
        <span className="husk-header-context" aria-current="location" data-tauri-drag-region>{context}</span>
      </nav>
      <div className="husk-header-drag-space" data-tauri-drag-region />
      <div className="husk-header-actions">
        <button
          type="button"
          className="husk-header-search"
          onClick={onOpenSearch}
          aria-label="Search files, history, commands and actions"
          title={`Search files, history, commands and actions (${IS_MAC ? "⌘K" : "Ctrl+K"})`}
        >
          <HugeiconsIcon icon={Search01Icon} size={15} strokeWidth={1.75} />
          <span className="husk-header-search-label">Jump to…</span>
          <kbd>{IS_MAC ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        {aiEnabled && (
          <button
            type="button"
            className="husk-header-ai"
            onClick={onOpenAi}
            aria-label={BRAND.ask}
            aria-pressed={activeKind === "ai"}
            title={BRAND.ask}
          >
            <GlyphMark size={15} />
            <span>{BRAND.ask}</span>
          </button>
        )}
        {aiEnabled && (
          <button
            type="button"
            className="husk-header-pair"
            onClick={() => toggleComposer()}
            aria-pressed={paired}
            title={`${paired ? "Hide" : "Show"} ${BRAND.ask} beside the terminal (${IS_MAC ? "⌘⇧L" : "Ctrl+Shift+L"})`}
          >
            {paired ? "Hide chat" : "Side by side"}
          </button>
        )}
      </div>
      {USE_CUSTOM_WINDOW_CONTROLS && <WindowControls />}
    </header>
  );
}
