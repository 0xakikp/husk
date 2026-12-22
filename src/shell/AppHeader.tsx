import { cn } from "@/lib/utils";
import { IS_MAC, USE_CUSTOM_WINDOW_CONTROLS } from "@/lib/platform";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Search01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { BRAND } from "../brand/brand";
import { GlyphLockup, GlyphMark } from "../brand/GlyphLogo";
import { useWorkspaceRoot } from "../workspace/store";
import type { ActiveKind } from "./types";
import "./AppHeader.css";

function WindowControls() {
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

export function AppHeader({
  onOpenSearch,
  onOpenSettings,
  onOpenAi,
  aiEnabled,
  activeKind,
}: {
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenAi: () => void;
  aiEnabled: boolean;
  activeKind: ActiveKind;
}) {
  const workspace = useWorkspaceRoot();
  const workspaceName = workspace.split(/[\\/]/).filter(Boolean).pop() || workspace || BRAND.name;

  return (
    <header
      data-tauri-drag-region
      className={cn("husk-app-header", IS_MAC && "husk-app-header-mac")}
    >
      <span className="husk-header-brand" data-tauri-drag-region><GlyphLockup height={17} /></span>
      {/* The workspace has one quiet identity in the window chrome. Keep the
          full path available without taking space away from session tabs. */}
      <div className="husk-header-workspace" title={workspace || `${BRAND.name} workspace`} data-tauri-drag-region>
        <span data-tauri-drag-region>{workspaceName}</span>
      </div>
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
        <button
          type="button"
          className="husk-header-settings"
          onClick={onOpenSettings}
          aria-label="Settings"
          aria-pressed={activeKind === "settings"}
          title="Settings"
        >
          <HugeiconsIcon icon={Settings01Icon} size={16} strokeWidth={1.75} />
        </button>
      </div>
      {USE_CUSTOM_WINDOW_CONTROLS && <WindowControls />}
    </header>
  );
}
