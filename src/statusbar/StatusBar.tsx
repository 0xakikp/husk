import { useEffect, useState, useSyncExternalStore } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { GitBranchIcon, AlertCircleIcon } from "@hugeicons/core-free-icons";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useWorkspaceRoot } from "../workspace/store";
import { headState, isRepo } from "../git/client";
import { headLabel } from "../git/repositoryWording";
import { noteObservedHead } from "../git/observedHeads";
import { useActiveTerminalExit } from "../ai/terminalContext";
import { lspStatusVisible, subscribeLspStatusVisible } from "../lsp/editorHooks";
import { LspStatusSlot } from "../lsp/LspStatusSlot";
import "./StatusBar.css";

export function StatusBar({
  onExplainError,
  showLanguageStatus = false,
}: {
  onExplainError?: () => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  /** The editor is the active view: show its language server, if any. */
  showLanguageStatus?: boolean;
}) {
  const root = useWorkspaceRoot();
  const lspVisible = useSyncExternalStore(subscribeLspStatusVisible, lspStatusVisible, lspStatusVisible) && showLanguageStatus;
  const exit = useActiveTerminalExit();
  const [git, setGit] = useState({ root: "", branch: "" });
  const branch = git.root === root ? git.branch : "";

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const branch = root && await isRepo(root) ? headLabel(await headState(root)) : "";
        // What was read, for the Tab Navigator (it never runs Git itself).
        if (root) noteObservedHead(root, branch || null);
        if (alive) setGit({ root, branch });
      } catch {
        // A failed read must not retain a branch from another folder or reject
        // an unobserved background promise.
        if (alive) setGit({ root, branch: "" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [root]);

  const canExplainError = exit != null && exit !== 0 && Boolean(onExplainError);
  // Navigation and workspace identity belong to the rail/header. This footer
  // only adds status that is not already shown there, and no empty chrome.
  if (!branch && !canExplainError && !lspVisible) return null;

  return (
    <TooltipProvider delayDuration={300}>
      <div className="workspace-status" role="group" aria-label="Workspace status">
        {branch ? (
          <span className="workspace-status__branch" title={`Workspace Git: ${branch}`}>
            <HugeiconsIcon icon={GitBranchIcon} size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>{branch}</span>
          </span>
        ) : null}
        {lspVisible ? <LspStatusSlot /> : null}
        {canExplainError ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onExplainError}
                className="workspace-status__error"
                aria-label={`Explain terminal error, exit ${exit}`}
              >
                <HugeiconsIcon icon={AlertCircleIcon} size={12} strokeWidth={1.75} aria-hidden="true" />
                Exit {exit} · Explain
              </button>
            </TooltipTrigger>
            <TooltipContent>Explain this error (AI)</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
