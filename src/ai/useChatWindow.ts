import { useLayoutEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { AiMessage } from "./sessionStore";
import { captureTerminalTarget, isCurrentTerminalTarget } from "./terminalTarget";
import { CHAT_INPUT, CHAT_VIEW, CHAT_WINDOW, TRANSCRIPT_LIMIT, detachedChat, setDetachedChat, transcript, type ChatInput, type ChatView } from "./popout";

type Source = Omit<ChatView, "messages" | "privacy" | "revision"> & {
  messages: AiMessage[];
  owner: string;
  route: string;
  conversation: string;
  enabled: boolean;
  edit: (text: string) => void;
  send: (text: string) => Promise<void>;
  stop: () => void;
  pickModel: (providerId: string, model: string, confirmed: boolean) => void;
  onReview: () => void;
  /** Open Save note for this message in the main window. */
  saveNote: (index: number) => void;
  close: (hide: boolean) => void;
  error: () => void;
};

let opening = false;

// One native view, never a second session store. Limit streaming updates to
// ten per second and never relay raw terminal context, credentials or raw
// traces; only the described provenance a reply already shows when docked.
export function useChatWindow(source: Source) {
  const latest = useRef(source);
  const link = useRef<{ refresh: () => void; dispose: () => void } | null>(null);
  useLayoutEffect(() => {
    latest.current = source;
    link.current?.refresh();
  });
  useLayoutEffect(() => () => link.current?.dispose(), []);

  return async () => {
    const existing = detachedChat();
    if (existing) return existing.focus();
    if (link.current || opening) return;
    opening = true;
    const target = captureTerminalTarget();
    let child: WebviewWindow | undefined;
    let ready = false, done = false, attach = false, sending = false;
    let revision = 0;
    let timer: number | undefined;
    const listeners: (() => void)[] = [];
    const retain = (fn: () => void) => done ? fn() : listeners.push(fn);
    const finish = (failed = false, unmount = false) => {
      if (done) return;
      done = true;
      opening = false;
      window.clearTimeout(timer);
      listeners.forEach(fn => fn());
      link.current = null;
      if (detachedChat()?.owner === source.owner) {
        const hide = !!detachedChat()?.privacy && !attach;
        if (!unmount) latest.current.close(hide);
        setDetachedChat(null);
      }
      if (failed || unmount) void child?.close().catch(() => {});
      if (failed && !unmount) latest.current.error();
    };
    const block = () => {
      const s = latest.current;
      if (s.route !== source.route || s.workspace !== source.workspace ||
          (target.ptyId != null ? !isCurrentTerminalTarget(target) : captureTerminalTarget().ptyId != null)) {
        return "Return to the original terminal and folder to send.";
      }
      return s.blocked;
    };
    const publish = () => {
      timer = undefined;
      if (done || !ready || !child) return;
      const s = latest.current;
      const view: ChatView = {
        name: s.name, workspace: s.workspace, messages: transcript(s.messages),
        input: s.input, busy: s.busy, context: s.context, blocked: block(),
        privacy: !!detachedChat()?.privacy, chrome: s.chrome, revision,
        scope: s.scope, model: s.model, models: s.models, task: s.task, review: s.review,
      };
      void child.emitTo(CHAT_WINDOW, CHAT_VIEW, view).catch(() => finish(true));
    };
    const refresh = () => {
      if (!latest.current.enabled || latest.current.conversation !== source.conversation) return finish(false, true);
      if (ready && timer === undefined) timer = window.setTimeout(publish, 100);
    };
    link.current = { refresh, dispose: () => finish(false, true) };
    timer = window.setTimeout(() => finish(true), 12000);
    try {
      const main = getCurrentWindow();
      retain(await main.listen<ChatInput>(CHAT_INPUT, ({ payload: action }) => {
        if (done || !child) return;
        if (action.type === "ready") {
          window.clearTimeout(timer);
          ready = true;
          opening = false;
          revision = 0;
          setDetachedChat({ owner: source.owner, route: source.route, privacy: detachedChat()?.privacy ?? false,
            focus: () => {
              if (!child) return;
              const win = child;
              void win.unminimize().then(() => win.setFocus()).catch(() => latest.current.error());
            } });
          timer = window.setTimeout(publish, 0);
          return;
        }
        const state = detachedChat();
        if (!ready || state?.owner !== source.owner) return;
        const s = latest.current;
        if (action.type === "attach") {
          attach = true;
          void child.close().then(() => main.setFocus()).catch(() => finish(true));
        } else if (action.type === "privacy") {
          setDetachedChat({ ...state, privacy: !state.privacy });
          refresh();
        } else if (action.type === "stop") {
          s.stop();
        } else if (action.type === "model") {
          if (s.busy || typeof action.providerId !== "string" || typeof action.model !== "string") return;
          s.pickModel(action.providerId, action.model, action.confirmed === true);
          refresh();
        } else if (action.type === "save-note") {
          // Vault capture lives in the main window. Re-check the target there:
          // only a finished reply, mapped from the projected transcript.
          if (!Number.isSafeInteger(action.index) || action.index < 0) return;
          const index = Math.max(0, s.messages.length - TRANSCRIPT_LIMIT) + action.index;
          const message = s.messages[index];
          if (!message || message.role !== "assistant" || message.streaming || !message.content.trim()) return;
          attach = true;
          s.saveNote(index);
          void child.close().then(() => main.setFocus()).catch(() => finish(true));
        } else if (action.type === "review") {
          attach = true;
          s.onReview();
          void child.close().then(() => main.setFocus()).catch(() => finish(true));
        } else if (action.type === "draft" || action.type === "send") {
          if (!Number.isSafeInteger(action.revision) || action.revision <= revision || typeof action.text !== "string") return;
          revision = action.revision;
          if (s.busy || sending || s.blocked) { refresh(); return; }
          s.edit(action.text);
          if (action.type === "send" && !block() && action.text.trim()) {
            sending = true;
            void s.send(action.text).finally(() => { sending = false; refresh(); });
          }
          refresh();
        }
      }));
      if (done) return;
      child = new WebviewWindow(CHAT_WINDOW, {
        title: "Ask Glyph", url: "index.html?view=ask-husk", width: 480, height: 700,
        minWidth: 340, minHeight: 320, resizable: true, focus: true,
      });
      retain(await child.once("tauri://error", () => finish(true)));
      retain(await child.once("tauri://destroyed", () => finish()));
    } catch {
      finish(true);
    }
  };
}
