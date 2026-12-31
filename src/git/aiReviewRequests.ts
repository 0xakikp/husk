/* Requests to open an AI review from elsewhere (PHASE10B §7): a selection in
   the editor, or a pull request's branch. The request waits here until Source
   Control takes it, since Source Control may not be on screen yet: the app
   shows it, it mounts, and it takes the request then. Only the newest request
   is kept, and one made while AI is off is dropped. The panel reads the code
   locally; nothing is sent until the person presses Review with AI. */

export type AiReviewRequest =
  | { kind: "commit"; commit: string }
  | { kind: "branch"; base: string }
  /** A pull request at the head that was read, already fetched (pullRequestWorktree.ts). */
  | { kind: "pull"; number: number; head: string; base: string }
  /** `file` is the editor's absolute path; Source Control checks that it is in its repository. */
  | { kind: "selection"; file: string; startLine: number; text: string };

let pending: AiReviewRequest | null = null;
const listeners = new Set<() => void>();

export function requestAiReview(request: AiReviewRequest): void {
  pending = request;
  for (const listener of [...listeners]) listener();
}

/** The pending request, once: taking it clears it. */
export function takeAiReviewRequest(): AiReviewRequest | null {
  const request = pending;
  pending = null;
  return request;
}

export function onAiReviewRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
