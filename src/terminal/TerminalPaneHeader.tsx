import { getSessionHandle, openTerminalHistory } from "./registry";
import { askAboutFocusedTerminal } from "../ai/bubbleStore";
import { usePrefs } from "../settings/preferences";
import { HuskContextMenu, HuskContextMenuContent, HuskContextMenuItem, HuskContextMenuSeparator, HuskContextMenuTrigger } from "../components/HuskContextMenu";
import { commandCenterShortcut, historyShortcut, useOpenCommandCenter } from "../shell/menuShortcuts";

/** Pane chrome is outside xterm: it never becomes terminal output or history. */
export function TerminalPaneHeader({ leafId, label, active, onFocus, onClose, onSplit, onOpenLogs, maximized, onToggleMaximize, onMoveToTab }: {
  leafId: number;
  label: string;
  active: boolean;
  onFocus: () => void;
  onClose: () => void;
  onSplit: (dir: "row" | "col") => void;
  onOpenLogs: () => void;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  onMoveToTab?: () => void;
}) {
  const aiEnabled = usePrefs().aiEnabled;
  const openCommandCenter = useOpenCommandCenter();
  const focusPane = () => {
    onFocus();
    getSessionHandle(leafId)?.focus();
  };
  const askAboutPane = () => {
    focusPane();
    askAboutFocusedTerminal();
  };
  const toggleSize = () => {
    onToggleMaximize?.();
    getSessionHandle(leafId)?.focus();
  };
  return <HuskContextMenu>
    <HuskContextMenuTrigger asChild>
      <div className="pane-header">
        <button
          type="button"
          className="pane-label"
          aria-label={`Focus ${label}`}
          aria-pressed={active}
          title={onToggleMaximize
            ? `Focus ${label} · Double-click to ${maximized ? "restore split layout" : "maximize pane"}`
            : `Focus ${label}`}
          onClick={focusPane}
          onDoubleClick={onToggleMaximize ? toggleSize : undefined}
        >
          <svg className="pane-label-icon" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
            <path d="m4 6 2 2-2 2m4 0h3" />
          </svg>
          <span className="pane-label-text">{label}</span>
        </button>
        {maximized && onToggleMaximize && (
          /* Maximizing hides the other panes; the way back stays in view on
             the pane that is left, not only in its menu or a double-click. */
          <button type="button" className="pane-restore" aria-label="Restore split layout"
            title="Restore split layout · or double-click the pane name" onClick={toggleSize}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 2.5V6H2.5M10 13.5V10h3.5M13.5 6H10V2.5M2.5 10H6v3.5" />
            </svg>
          </button>
        )}
        {onMoveToTab && (
          <button type="button" className="pane-move" aria-label={`Move ${label} to new tab`}
            title="Move to new tab" onClick={onMoveToTab}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 13 13 3M4 3h9v9" />
            </svg>
          </button>
        )}
        <button type="button" className="pane-close" aria-label={`Close ${label}`} title={`Close ${label}`} onClick={onClose}>×</button>
      </div>
    </HuskContextMenuTrigger>
    <HuskContextMenuContent title={label} onCloseAutoFocus={(event) => event.preventDefault()}>
      <HuskContextMenuItem onSelect={focusPane}>Focus pane</HuskContextMenuItem>
      {aiEnabled && <HuskContextMenuItem onSelect={askAboutPane}>Ask about this pane</HuskContextMenuItem>}
      <HuskContextMenuItem onSelect={onOpenLogs}>Open terminal logs</HuskContextMenuItem>
      {onToggleMaximize && <HuskContextMenuItem onSelect={toggleSize}>{maximized ? "Restore split layout" : "Maximize pane"}</HuskContextMenuItem>}
      {onMoveToTab && <HuskContextMenuItem onSelect={onMoveToTab}>Move to new tab</HuskContextMenuItem>}
      <HuskContextMenuSeparator />
      <HuskContextMenuItem onSelect={() => onSplit("row")}>Split right</HuskContextMenuItem>
      <HuskContextMenuItem onSelect={() => onSplit("col")}>Split down</HuskContextMenuItem>
      <HuskContextMenuSeparator />
      <HuskContextMenuItem danger onSelect={onClose}>Close pane</HuskContextMenuItem>
      {(openCommandCenter || active) && <HuskContextMenuSeparator />}
      {openCommandCenter && <HuskContextMenuItem shortcut={commandCenterShortcut()} onSelect={() => openCommandCenter()}>Command Center…</HuskContextMenuItem>}
      {/* Recall takes the Ctrl+R path (registry.openTerminalHistory), which only
          the active pane's view answers, so another pane's header leaves it out. */}
      {active && <HuskContextMenuItem shortcut={historyShortcut()} onSelect={() => openTerminalHistory(leafId)}>Search command history…</HuskContextMenuItem>}
    </HuskContextMenuContent>
  </HuskContextMenu>;
}
