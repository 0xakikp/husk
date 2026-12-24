import { useSyncExternalStore } from "react";

/**
 * Quit protection. Lists only work Glyph has actually observed running:
 * - terminal commands between an observed start and completion (OSC 133);
 * - background jobs that have not exited (shell_bg_list);
 * - Ask Glyph replies still streaming;
 * - editor files with unsaved text, which quitting loses.
 * Idle shells, including idle retained closed terminals, never prompt.
 * The safe default is to keep working; nothing is ended until "Quit anyway".
 */
export type QuitWorkKind = "agent" | "command" | "remote-connection" | "remote-command" | "job" | "ai" | "unsaved";
export type QuitWorkItem = Readonly<{
  id: string;
  kind: QuitWorkKind;
  title: string;
  /** What quitting does to it, stated plainly. */
  effect: string;
  /** Running in a terminal that was closed but is still retained. */
  retained?: boolean;
  startedAt?: number;
}>;

export type ObservedTerminalWork = Readonly<{ leafId: number; label: string; executable: string; startedAt: number; remote: boolean; host: string | null }>;
export type ObservedJob = Readonly<{ handle: number; command: string; exited: boolean; started_at_ms: number }>;

const AGENTS = new Set(["claude", "codex", "aider", "gemini", "opencode", "goose", "amp", "cursor-agent", "copilot", "crush", "qwen"]);

/** A coding agent's command name, as quit protection and the Tab Navigator name it. */
export function isCodingAgent(executable: string): boolean {
  return AGENTS.has(executable);
}
const CONNECTIONS = new Set(["ssh", "mosh", "autossh", "et"]);

export type TerminalWorkKind = "remote-connection" | "remote-command" | "agent" | "command";
/** What observed terminal work is, as quit protection and closing tabs describe it. */
export function terminalWorkKind(work: Pick<ObservedTerminalWork, "executable" | "remote">): TerminalWorkKind {
  return CONNECTIONS.has(work.executable) ? "remote-connection"
    : work.remote ? "remote-command"
      : AGENTS.has(work.executable) ? "agent" : "command";
}

export function classifyQuitWork(
  terminals: readonly ObservedTerminalWork[],
  jobs: readonly ObservedJob[],
  aiReplies: number,
  retainedLeaves: ReadonlySet<number> = new Set(),
): QuitWorkItem[] {
  const items: QuitWorkItem[] = [];
  for (const work of terminals) {
    const retained = retainedLeaves.has(work.leafId);
    const host = work.host ?? "the remote host";
    const base = { id: `term-${work.leafId}`, title: work.label, retained, startedAt: work.startedAt };
    const kind = terminalWorkKind(work);
    if (kind === "remote-connection") {
      items.push({ ...base, kind: "remote-connection",
        effect: `Quitting closes this connection${work.host ? ` to ${work.host}` : ""}. Work on that host stops unless it runs in tmux, screen or nohup.` });
    } else if (kind === "remote-command") {
      items.push({ ...base, kind: "remote-command",
        effect: `Runs on ${host}. Quitting closes the connection, so it may stop unless it is detached.` });
    } else if (kind === "agent") {
      items.push({ ...base, kind: "agent", effect: "A coding agent on this computer. Quitting ends it." });
    } else {
      items.push({ ...base, kind: "command", effect: "Runs on this computer. Quitting ends it." });
    }
  }
  for (const job of jobs) {
    if (job.exited) continue;
    items.push({ id: `job-${job.handle}`, kind: "job", title: job.command.slice(0, 120) || "Background job",
      effect: "Background job on this computer. Quitting ends it.", startedAt: job.started_at_ms });
  }
  if (aiReplies > 0) {
    items.push({ id: "ai", kind: "ai", title: aiReplies === 1 ? "Ask Glyph is replying" : `Ask Glyph is replying in ${aiReplies} conversations`,
      effect: "The reply stops. What has arrived so far is kept." });
  }
  return items;
}

/* One pending confirmation at a time; the dialog resolves it. */
type Pending = { items: readonly QuitWorkItem[]; resolve: (quit: boolean) => void };
let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

/** Resolves true only when the person chooses to quit. No items: true, no prompt. */
export function requestQuitConfirmation(items: readonly QuitWorkItem[]): Promise<boolean> {
  if (!items.length) return Promise.resolve(true);
  if (pending) return Promise.resolve(false);
  return new Promise((resolve) => {
    pending = { items, resolve: (quit) => { pending = null; emit(); resolve(quit); } };
    emit();
  });
}

export function useQuitConfirmation(): Pending | null {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => pending);
}

/** Gathers observed work now. Each source fails closed to "nothing observed"
 *  except jobs, whose listing failure is reported as unknown work. */
export async function collectQuitWork(): Promise<QuitWorkItem[]> {
  const [{ listTerminalWork }, { getClosedTerminals }, { activeAiRequestCount }] = await Promise.all([
    import("../terminal/registry"), import("../terminal/closedTerminals"), import("../ai/requestLifecycle"),
  ]);
  const retained = new Set<number>();
  const { leafIds } = await import("../terminal/paneUtils");
  for (const closed of getClosedTerminals()) if (closed.live) for (const id of leafIds(closed.root)) retained.add(id);
  let jobs: ObservedJob[] = [];
  let jobsUnknown = false;
  try {
    const { bgList } = await import("../jobs/client");
    jobs = await bgList();
  } catch { jobsUnknown = true; }
  const items = classifyQuitWork(listTerminalWork(), jobs, activeAiRequestCount(), retained);
  if (jobsUnknown) items.push({ id: "jobs-unknown", kind: "job", title: "Background jobs could not be checked",
    effect: "If any are running, quitting ends them." });
  return [...items, ...await unsavedEditorWork()];
}

const UNSAVED_EFFECT = {
  modified: "Its unsaved changes are lost.",
  new: "It was never saved; its text is lost.",
  deleted: "Deleted on disk; the text in the editor is lost.",
} as const;

/** Editor files whose unsaved text quitting would lose. Only files already
 *  marked unsaved are checked, so Monaco is never loaded just to quit. */
export async function unsavedEditorWork(): Promise<QuitWorkItem[]> {
  const { unsavedPaths } = await import("../editor/dirtyStore");
  const candidates = unsavedPaths();
  if (!candidates.length) return [];
  const { unsavedStateOf } = await import("../editor/unsavedFiles");
  return candidates.flatMap(({ path }) => {
    const state = unsavedStateOf(path);
    // Folder and name, so two files with one name stay distinguishable.
    const title = path.split(/[\\/]/).filter(Boolean).slice(-2).join("/") || path;
    return state ? [{ id: `unsaved-${path}`, kind: "unsaved" as const, title, effect: UNSAVED_EFFECT[state] }] : [];
  });
}

let confirmedQuit = false;
/** Set once the person has confirmed, so the follow-on window close does not ask twice. */
export function markQuitConfirmed() { confirmedQuit = true; }
export async function confirmQuitIfBusy(): Promise<boolean> {
  if (confirmedQuit) return true;
  const quit = await requestQuitConfirmation(await collectQuitWork());
  if (quit) confirmedQuit = true;
  return quit;
}

/** Menu Quit (macOS Cmd+Q), and on macOS also Dock Quit, logout, restart and
 *  Apple Event quit (src-tauri/src/quit_hook.rs): protection, then the same saves as closing the
 *  window, then the native exit. Any failure keeps Glyph open and says why. */
export async function installQuitRequestHandler(): Promise<() => void> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return () => {};
  const [{ listen }, { invoke }] = await Promise.all([import("@tauri-apps/api/event"), import("@tauri-apps/api/core")]);
  let busy = false;
  return listen("glyph://quit-requested", async () => {
    if (busy) return;
    busy = true;
    // A system request (Dock Quit, logout, restart) is waiting in AppKit for
    // an answer; keeping Glyph open must say no, or macOS keeps waiting.
    const keepRunning = () => invoke("app_quit_cancel").catch(() => {});
    try {
      if (!await confirmQuitIfBusy()) { await keepRunning(); return; }
      const [{ flushSessionPersistence, hasUnsavedSessions }, { flushTerminalHistories }] = await Promise.all([
        import("../ai/sessionStore"), import("../terminal/scrollbackPersistence"),
      ]);
      if (hasUnsavedSessions() && !await flushSessionPersistence()) throw new Error("Chats could not be saved.");
      if (!await flushTerminalHistories()) throw new Error("Recent terminal output could not be saved.");
      await invoke("app_quit");
    } catch (error) {
      confirmedQuit = false;
      await keepRunning();
      const { toast } = await import("../toast/store");
      toast({ title: "Glyph did not quit", message: `${error instanceof Error ? error.message : String(error)} Your work is still open.`, variant: "error", duration: 0 });
    } finally { busy = false; }
  });
}
