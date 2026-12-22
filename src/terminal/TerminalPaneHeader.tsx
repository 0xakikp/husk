import { getSessionHandle } from "./registry";
import { HuskContextMenu, HuskContextMenuContent, HuskContextMenuItem, HuskContextMenuSeparator, HuskContextMenuTrigger } from "../components/HuskContextMenu";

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
  const focusPane = () => {
    onFocus();
    getSessionHandle(leafId)?.focus();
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
          title={`Focus ${label}`}
          onClick={focusPane}
        >
          <svg className="pane-label-icon" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
            <path d="m4 6 2 2-2 2m4 0h3" />
          </svg>
          <span className="pane-label-text">{label}</span>
        </button>
        {onToggleMaximize && (
          <button type="button" className="pane-maximize" data-maximized={!!maximized} aria-label={`${maximized ? "Restore" : "Maximize"} ${label}`}
            title={maximized ? "Restore split layout" : "Maximize pane"}
            onClick={toggleSize}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <path d={maximized ? "M2 6h4V2m4 0v4h4M2 10h4v4m4 0v-4h4" : "M2 6V2h4m4 0h4v4M2 10v4h4m4 0h4v-4"} />
            </svg>
            {maximized && "Restore"}
          </button>
        )}
        <button type="button" className="pane-close" aria-label={`Close ${label}`} title={`Close ${label}`} onClick={onClose}>×</button>
      </div>
    </HuskContextMenuTrigger>
    <HuskContextMenuContent title={label} onCloseAutoFocus={(event) => event.preventDefault()}>
      <HuskContextMenuItem onSelect={focusPane}>Focus pane</HuskContextMenuItem>
      <HuskContextMenuItem onSelect={onOpenLogs}>Open terminal logs</HuskContextMenuItem>
      {onToggleMaximize && <HuskContextMenuItem onSelect={toggleSize}>{maximized ? "Restore split layout" : "Maximize pane"}</HuskContextMenuItem>}
      {onMoveToTab && <HuskContextMenuItem onSelect={onMoveToTab}>Move to new tab</HuskContextMenuItem>}
      <HuskContextMenuSeparator />
      <HuskContextMenuItem onSelect={() => onSplit("row")}>Split right</HuskContextMenuItem>
      <HuskContextMenuItem onSelect={() => onSplit("col")}>Split down</HuskContextMenuItem>
      <HuskContextMenuSeparator />
      <HuskContextMenuItem danger onSelect={onClose}>Close pane</HuskContextMenuItem>
    </HuskContextMenuContent>
  </HuskContextMenu>;
}
