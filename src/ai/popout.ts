import { useSyncExternalStore } from "react";
import type { AiMessage } from "./sessionStore";
import type { Prefs } from "../settings/preferences";

export const CHAT_WINDOW = "ask-husk";
export const CHAT_INPUT = "ask-husk:input";
export const CHAT_VIEW = "ask-husk:view";

// Only the main window owns requests, persistence, attachments and approvals.
export type ChatView = {
  name: string;
  workspace: string;
  messages: Pick<AiMessage, "role" | "content" | "streaming" | "notice">[];
  input: string;
  busy: boolean;
  blocked: string;
  context: string[];
  privacy: boolean;
  revision: number;
  chrome: Pick<Prefs, "theme" | "darkTheme" | "accentColor" | "fontFamily" | "animationsEnabled">;
};
export type ChatInput =
  | { type: "draft" | "send"; text: string; revision: number }
  | { type: "stop" | "attach" | "ready" | "privacy" };

export function transcript(messages: AiMessage[]): ChatView["messages"] {
  return messages.slice(-100).map(({ role, content, streaming, notice }) => ({ role, content, streaming, notice }));
}

type Detached = { owner: string; route: string; privacy: boolean; focus: () => void };
let current: Detached | null = null;
const subscribers = new Set<() => void>();
export const detachedChat = () => current;
export function setDetachedChat(next: Detached | null) {
  current = next;
  subscribers.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}
export function useDetachedChat() {
  return useSyncExternalStore(subscribe, detachedChat);
}
