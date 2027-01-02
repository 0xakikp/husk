import { useEffect, useState, useSyncExternalStore } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, InformationCircleIcon } from "@hugeicons/core-free-icons";
import { getActiveSessionId, getAllSessions, getSession, subscribeActiveSession, subscribeSessions, setActiveSessionId } from "../ai/sessionStore";
import { conversationScope, scopeLabel } from "../ai/conversationScope";
import { resolveConversationModel } from "../ai/conversationModel";
import { useConfig } from "../ai/store";
import { deriveAiTaskStages, type AiTaskState } from "../ai/taskMode";
import { getPendingEdits, subscribePendingEdits } from "../ai/pendingEdits";
import { getPendingMcpActions, subscribePendingMcpActions } from "../ai/pendingActions";
import { getPendingTerminalRuns, subscribePendingTerminalRuns } from "../ai/pendingTerminalRuns";
import { collectReviewItems } from "../ai/reviewIndicatorItems";
import { useSessionReviewQueue } from "../ai/reviewQueue";
import { askAboutFocusedTerminal, getShownConversation, openConversation, subscribeShownConversation } from "../ai/bubbleStore";
import { useActiveTerminalCwd, useActiveTerminalExit, useActiveTerminalPane, readActiveTerminalCommand, subscribeTerminalState } from "../ai/terminalContext";
import { loadProjectLensSnapshot, peekProjectLensSnapshot, subscribeProjectLens, type ProjectLensSnapshot } from "../ai/projectLens";
import { workspaceDisplayName } from "../ai/workspaceScope";
import { useWorkspaceRoot } from "../workspace/store";
import { usePrefs } from "../settings/preferences";
import { PanelHeader } from "./PanelHeader";
import "./ContextPanel.css";
import { changesLabel } from "../git/repositoryWording";
import { lensHead } from "../ai/projectLensSummary";

/**
 * The adaptive contextual inspector (Phase 08B): what Glyph knows about what
 * you are focused on — the pane, the conversation and the project — from
 * local state only. It sends nothing to a provider, and the project section
 * shows Project Lens's cached snapshot; inspecting is an explicit action.
 */
function useStore<T>(subscribe: (fn: () => void) => () => void, read: () => T): T {
  return useSyncExternalStore(subscribe, read);
}

/** Status and the current step, as the task card names them: no percentage,
    which would suggest measured progress that does not exist. */
function taskLine(task: AiTaskState): string {
  const stages = deriveAiTaskStages(task);
  const current = stages.find((stage) => stage.state === "review") ?? stages.find((stage) => stage.state === "active");
  const status = task.status === "running" ? "Running" : task.status === "paused" ? "Paused" : task.status === "stopped" ? "Stopped" : "Finished";
  return current && task.status === "running" ? `${status} · ${current.label}` : status;
}

export function ContextPanel({ onClose }: { onClose: () => void }) {
  const prefs = usePrefs();
  const cwd = useActiveTerminalCwd();
  const exit = useActiveTerminalExit();
  const pane = useActiveTerminalPane();
  const command = useStore(subscribeTerminalState, readActiveTerminalCommand);
  const config = useConfig();
  const root = useWorkspaceRoot();
  useStore(subscribeSessions, getAllSessions);
  const globalId = useStore(subscribeActiveSession, getActiveSessionId);
  const shownId = useStore(subscribeShownConversation, getShownConversation);
  // The conversation on screen in Ask Glyph, else the global selection.
  const activeId = shownId ?? globalId;
  const edits = useSessionReviewQueue(getPendingEdits, subscribePendingEdits);
  const actions = useSessionReviewQueue(getPendingMcpActions, subscribePendingMcpActions);
  const runs = useStore(subscribePendingTerminalRuns, getPendingTerminalRuns);
  const [snapshot, setSnapshot] = useState<ProjectLensSnapshot | null>(() => (root ? peekProjectLensSnapshot(root) : null));
  const [inspecting, setInspecting] = useState(false);
  const [lensError, setLensError] = useState("");

  useEffect(() => {
    setSnapshot(root ? peekProjectLensSnapshot(root) : null);
    setLensError("");
    return root ? subscribeProjectLens(() => setSnapshot(peekProjectLensSnapshot(root))) : undefined;
  }, [root]);

  const paneChats = pane ? getAllSessions().filter((session) => {
    const scope = conversationScope(session);
    return !session.archived && scope.kind === "pane" && scope.paneKey === pane.key;
  }) : [];
  const conversation = activeId ? getSession(activeId) : null;
  const scope = conversation ? scopeLabel(conversationScope(conversation)) : null;
  const model = conversation ? resolveConversationModel(conversation, config) : null;
  const waiting = conversation ? collectReviewItems(conversation.id, edits, actions, runs).length : 0;

  const inspect = async () => {
    if (!root) return;
    setInspecting(true);
    setLensError("");
    try { setSnapshot(await loadProjectLensSnapshot(root, true)); }
    catch (error) { setLensError(String(error instanceof Error ? error.message : error)); }
    finally { setInspecting(false); }
  };

  return (
    <section className="context-panel" aria-label="Context">
      {/* A docked panel's header (PanelHeader): its capsule, what it covers
          as context, and its close control on the right. */}
      <PanelHeader className="context-panel-head" icon={InformationCircleIcon} title="Context"
        context="Focused pane, conversation and project · from this device only"
        actions={<button type="button" className="context-panel-close panel-header-action" onClick={onClose} aria-label="Close context" title="Close context">
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} />
        </button>} />

      <div className="context-panel-body">
        <section aria-label="Focused pane">
          <h3>Focused pane</h3>
          {cwd ? <p className="context-panel-lead" title={cwd}>{workspaceDisplayName(cwd)}</p> : <p className="context-panel-muted">No terminal is focused.</p>}
          {command ? <p><span className="context-panel-muted">Running</span> <code>{command}</code></p> : null}
          {exit !== null ? <p><span className="context-panel-muted">Last command exited</span> {exit === 0 ? "successfully" : `with ${exit}`}</p> : null}
          {paneChats.length ? (
            <ul className="context-panel-list" aria-label="Conversations for this pane">
              {paneChats.slice(0, 4).map((session) => (
                <li key={session.id}>
                  <button type="button" onClick={() => openConversation(session.id, setActiveSessionId)}>{session.name}</button>
                </li>
              ))}
            </ul>
          ) : null}
          {prefs.aiEnabled && cwd ? (
            <div className="context-panel-actions">
              <button type="button" onClick={askAboutFocusedTerminal} title="Opens Ask Glyph with this pane's output attached for you to review before sending.">Ask about this pane</button>
            </div>
          ) : null}
        </section>

        {conversation && scope && model ? (
          <section aria-label="Conversation">
            <h3>Conversation</h3>
            <p className="context-panel-lead">{conversation.name}</p>
            <p className="context-panel-muted">{scope.kind === "Standalone" ? "General" : `${scope.kind} · ${scope.name}`} · {model.provider.label} · {model.model}{model.source === "default" ? " (default)" : ""}</p>
            {conversation.task ? (
              <p>Task: {conversation.task.objective} <span className="context-panel-muted">· {taskLine(conversation.task)}</span></p>
            ) : null}
            {waiting ? <p className="context-panel-attention">{waiting} waiting for your review</p> : null}
          </section>
        ) : null}

        <section aria-label="Project">
          <h3>Project</h3>
          {!root ? <p className="context-panel-muted">Open a folder to see its project context.</p> : snapshot ? (
            <>
              <p className="context-panel-lead">{snapshot.name}</p>
              <p className="context-panel-muted">
                {snapshot.git.isRepository ? `${lensHead(snapshot.git)} · ${changesLabel(snapshot.git.changedFiles)}` : "Not a Git repository"}
                {snapshot.stack.length ? ` · ${snapshot.stack.slice(0, 4).join(", ")}` : ""}
              </p>
              {snapshot.scripts.length ? (
                <p className="context-panel-scripts">{snapshot.scripts.slice(0, 6).map((script) => <code key={script.name}>{script.name}</code>)}</p>
              ) : null}
              <p className="context-panel-muted">Inspected locally at {new Date(snapshot.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. Nothing was sent anywhere.</p>
            </>
          ) : <p className="context-panel-muted">{workspaceDisplayName(root)} has not been inspected in this session.</p>}
          {root ? (
            <div className="context-panel-actions">
              <button type="button" disabled={inspecting} onClick={() => void inspect()} title="Reads the folder's manifests, README excerpt and Git status on this device. No AI is used.">
                {inspecting ? "Inspecting…" : snapshot ? "Refresh" : "Inspect project"}
              </button>
            </div>
          ) : null}
          {lensError ? <p className="context-panel-muted" role="alert">{lensError}</p> : null}
        </section>
      </div>
    </section>
  );
}
