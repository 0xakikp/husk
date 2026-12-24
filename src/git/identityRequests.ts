/* Requests to show the repository's identities (PHASE10B §10 and §12), from
   the Command Center. As with AI review requests, the request waits until
   Source Control takes it: the command shows Source Control, which takes the
   request when it mounts or is already showing, then opens what was asked
   for and reads it again. Nothing is changed.

   - "details": the commit identity details (author, signing, remotes, the
     GitHub account and how pushes sign in).
   - "form": the same, with the form to change this repository's author.
   - "account": the GitHub account selector for this repository. */

export type IdentityRequestKind = "details" | "form" | "account";

let pending: IdentityRequestKind | null = null;
const listeners = new Set<() => void>();

export function requestCommitIdentity(kind: IdentityRequestKind = "details"): void {
  pending = kind;
  for (const listener of [...listeners]) listener();
}

/** The waiting request, once: taking it clears it. */
export function takeCommitIdentityRequest(): IdentityRequestKind | null {
  const requested = pending;
  pending = null;
  return requested;
}

export function onCommitIdentityRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
