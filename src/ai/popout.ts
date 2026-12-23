import { useSyncExternalStore } from "react";
import type { AiMessage } from "./sessionStore";
import type { Prefs } from "../settings/preferences";
import type { ModelOption } from "./modelOptions";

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
  /** "Pane · relay", "Workspace · relay", "General". */
  scope: string;
  /** The conversation's provider and model, and the options it may switch to.
      Labels and ids only; never keys or endpoints. */
  model: { providerId: string; providerLabel: string; model: string; source: "default" | "inherited" | "chosen"; messages: number };
  models: ModelOption[];
  task: { objective: string; status: string; progress: number; stage: string } | null;
  /** Pending approvals, described; they are reviewed in the main window. */
  review: string[];
  chrome: Pick<Prefs, "theme" | "darkTheme" | "accentColor" | "fontFamily" | "animationsEnabled">;
};
export type ChatInput =
  | { type: "draft" | "send"; text: string; revision: number }
  | { type: "stop" | "attach" | "ready" | "privacy" | "review" }
  /** `confirmed` is required when the provider changes in a conversation
      with history; the main window checks again before applying. */
  | { type: "model"; providerId: string; model: string; confirmed: boolean };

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
