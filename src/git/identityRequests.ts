/* Requests to show the repository's identities (PHASE10B §10 and §12), from
   the Command Center and the Context Bar. As with AI review requests, the
   request waits until Source Control takes it: the command shows Source
   Control, which takes the request when it mounts or is already showing,
   then opens what was asked for and reads it again. Nothing is changed.

   - "details": the commit identity details (author, signing, remotes, the
     GitHub account and how pushes sign in).
   - "form": the same, with the form to change this repository's author.
   - "account": the GitHub account selector for this repository.

   A request from the Command Center is for the repository Source Control
   shows. One from the Context Bar names the terminal's repository (`root`,
   its top folder as Git prints it): Source Control opens the selector only
   if it shows that repository, and otherwise says so, so a choice never
   lands on a repository other than the one asked about. */

export type IdentityRequestKind = "details" | "form" | "account";
export type PendingIdentityRequest = { kind: IdentityRequestKind; root: string | null };

let pending: PendingIdentityRequest | null = null;
const listeners = new Set<() => void>();

export function requestCommitIdentity(kind: IdentityRequestKind = "details", root: string | null = null): void {
  pending = { kind, root: root || null };
  for (const listener of [...listeners]) listener();
}

/** The waiting request, once: taking it clears it. `shown`: the top folder
 *  of the repository Source Control shows, or null while it shows none. A
 *  request that names a repository keeps waiting until one is shown, so
 *  opening a repository from the workspace's list can still answer it. */
export function takeCommitIdentityRequest(shown: string | null = null): PendingIdentityRequest | null {
  if (!pending || (pending.root && !shown)) return null;
  const requested = pending;
  pending = null;
  return requested;
}

export function onCommitIdentityRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
