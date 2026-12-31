import { getAllSessions, tabSessionId, type AiSession } from "./sessionStore";
import { getProvider } from "./providers";
import type { AiTaskStatus } from "./taskMode";

/* Tasks across terminals (10C, roadmap §7). A task runs in its terminal's
   conversation, with that conversation's engine, in that terminal's folder:
   a worktree of its own when the terminal was opened there (PHASE10B §4).
   This reads only what the session store holds; nothing is asked anew. */

export type TerminalTask = { objective: string; status: AiTaskStatus; engine: string };

export function terminalTask(tabId: number, defaultProviderId: string, sessions: readonly AiSession[] = getAllSessions()): TerminalTask | null {
  const session = sessions.find((item) => item.id === tabSessionId(tabId));
  const task = session?.task;
  if (!task) return null;
  return { objective: task.objective, status: task.status, engine: getProvider(session.model?.providerId ?? defaultProviderId).label };
}
