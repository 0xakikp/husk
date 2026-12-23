import { StatusBar } from "../statusbar/StatusBar";
import { TerminalBottomBar } from "../terminal/TerminalBottomBar";
import type { ActiveKind } from "./types";

/** One app-wide footer, outside the sidebar/workspace row. Inactive terminal
 * status is unmounted so it cannot keep polling behind another active view. */
export function WorkspaceFooter({ activeKind, activeLeafId, onSendToTerminal, onOpenSourceControl, onExplainError }: {
  activeKind: ActiveKind;
  activeLeafId: number | null;
  onSendToTerminal: (text: string) => void;
  onOpenSourceControl: () => void;
  onExplainError?: () => void;
}) {
  return <footer className="precision-footer zoom-content flex shrink-0 flex-col" aria-label="Workspace status">
    {activeKind === "term" ? <TerminalBottomBar
      leafId={activeLeafId}
      onSendToTerminal={onSendToTerminal}
      onOpenSourceControl={onOpenSourceControl}
    /> : <StatusBar onExplainError={onExplainError} showLanguageStatus={activeKind === "file"} />}
  </footer>;
}
