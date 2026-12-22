/**
 * Ask Glyph activity, derived only from real request and tool lifecycle state
 * (PHASE05: "Only animate activity during a real request in production. Stop
 * on cancellation and completion."). Nothing here starts a timer or invents
 * progress: every state maps to something the composer already owns.
 *
 * CORE reference: design/native/chat.tsx `Fold` (Reading / Streaming /
 * Review) and design/native/style.css `glyph-step`.
 */
export type AskActivityState = "idle" | "reading" | "streaming" | "working" | "review";

export type AskActivityInput = {
  /** A user request is in flight (the composer's `busy`). */
  busy: boolean;
  /** Automatic command follow-up analysis is in flight. */
  automaticBusy?: boolean;
  /** The in-flight assistant message, if one has been created. */
  streamingText?: string | null;
  /** Name of a tool the provider is currently running, from the reply trace. */
  runningTool?: string | null;
  /** Approvals waiting for this conversation (edits, integrations, runs). */
  pendingReviews?: number;
};

export type AskActivity = { state: AskActivityState; label: string; animated: boolean };

export function askActivity(input: AskActivityInput): AskActivity {
  const inFlight = input.busy || Boolean(input.automaticBusy);
  if (inFlight && input.runningTool) {
    return { state: "working", label: `Working · ${input.runningTool}`, animated: true };
  }
  if (inFlight && input.streamingText && input.streamingText.trim()) {
    return { state: "streaming", label: "Streaming", animated: true };
  }
  if (inFlight) {
    return { state: "reading", label: input.automaticBusy && !input.busy ? "Reading command result" : "Reading", animated: true };
  }
  const reviews = input.pendingReviews ?? 0;
  if (reviews > 0) {
    return { state: "review", label: `Needs review · ${reviews}`, animated: false };
  }
  return { state: "idle", label: "", animated: false };
}
