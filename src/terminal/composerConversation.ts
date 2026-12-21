import { createSession, setActiveSessionId, type AiSession } from "../ai/sessionStore";

/** New chat is not Clear: keep the prior history, draft and approvals intact.
 * Only the workspace scope carries over, never edit consent or task state. */
export function createFullComposerConversation(current: AiSession): AiSession {
  const created = createSession({
    source: "ai-tab",
    workspacePath: current.workspacePath,
    remoteWorkspace: current.remoteWorkspace,
  });
  setActiveSessionId(created.id);
  return created;
}
