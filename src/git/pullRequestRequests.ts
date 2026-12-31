import type { PullRequestFilter } from "./pullRequests";

/* Requests to show pull requests (PHASE10B §13), from Source Control and the
   Command Center. As with identity and AI review requests, the request
   waits until the review workspace takes it: the command shows the
   workspace, which takes the request when it mounts or is already showing.
   Nothing is read from the provider until the workspace does it.

   `number`: open that pull request. `root`: the repository it was asked
   about (its top folder, as Git prints it). The workspace opens a numbered
   pull request only for the repository it shows, so a number never lands
   on another repository. `create`: start a new pull request from the
   branch checked out there (PHASE10B §15); nothing is created until the
   person confirms it in the workspace. `comment`, with a number and its
   repository: a finding from the AI review of that pull request's head
   (PHASE10B §18), drafted as a comment on its line once the workspace has
   read the changes at that head. Nothing is published until the person
   confirms it. */

/** A finding to draft as a comment: the head it was found at, its line on
 *  that head, and the text. */
export type PullRequestCommentDraft = { head: string; path: string; line: number; text: string };
export type PullRequestRequest = { filter?: PullRequestFilter; number?: number; create?: boolean; root?: string | null; comment?: PullRequestCommentDraft };

let pending: PullRequestRequest | null = null;
const listeners = new Set<() => void>();

export function requestPullRequests(request: PullRequestRequest = {}): void {
  pending = { ...request };
  for (const listener of [...listeners]) listener();
}

/** The waiting request, once: taking it clears it. */
export function takePullRequestRequest(): PullRequestRequest | null {
  const requested = pending;
  pending = null;
  return requested;
}

export function onPullRequestRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
