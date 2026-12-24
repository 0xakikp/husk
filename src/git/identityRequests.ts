/* Requests to show the commit identity (PHASE10B §10), from the Command
   Center. As with AI review requests, the request waits until Source Control
   takes it: the command shows Source Control, which takes the request when it
   mounts or is already showing, then opens the identity details and reads
   them again. Nothing is changed. */

let pending = false;
const listeners = new Set<() => void>();

export function requestCommitIdentity(): void {
  pending = true;
  for (const listener of [...listeners]) listener();
}

/** Whether a request is waiting, once: taking it clears it. */
export function takeCommitIdentityRequest(): boolean {
  const requested = pending;
  pending = false;
  return requested;
}

export function onCommitIdentityRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
