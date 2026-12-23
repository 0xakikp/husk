import { useSyncExternalStore } from "react";
import { displayEntryName } from "../explorer/entryNames";
import { repositoryCommonDir } from "./client";
import { recordedDefaultBranches } from "./workspaceActions";

/* Glyph asks before it publishes to an important branch:
   - the remote's default branch, known only from this clone's own record of
     it (refs/remotes/<remote>/HEAD, written by `git clone`,
     `git remote set-head`, or a Git 2.48+ fetch that finds it missing);
   - or a branch the person named for this repository.
   Nothing is inferred from a branch's name ("main" is not assumed to matter)
   and no remote is contacted. With no record and no name, nothing asks, and
   the publish panel says the default is unknown. */

export type PublishTarget = { remote: string; branch: string };
export type PublishReason = PublishTarget & { kind: "default" | "named" };

export function publishReason(target: PublishTarget, defaults: ReadonlyMap<string, string>, named: readonly string[]): PublishReason | null {
  if (defaults.get(target.remote) === target.branch) return { kind: "default", ...target };
  if (named.includes(target.branch)) return { kind: "named", ...target };
  return null;
}

/** A remote or branch name as shown when asking: Git allows bidirectional
 *  controls in ref names, so they are spelled out rather than allowed to
 *  reorder where the commits appear to go. */
export const visibleRefName = displayEntryName;

export function describePublishReason(reason: PublishReason): string {
  const branch = visibleRefName(reason.branch); const remote = visibleRefName(reason.remote);
  return reason.kind === "default"
    ? `${branch} is ${remote}'s default branch, as this clone recorded it (refs/remotes/${remote}/HEAD).`
    : `You asked Glyph to check with you before publishing to ${branch} in this repository.`;
}

/** The reason to ask before publishing `target` from the repository at
 *  `repoRoot`, read fresh: local refs and this device's named branches. */
export async function checkPublish(target: PublishTarget, repoRoot: string): Promise<PublishReason | null> {
  const [defaults, repository] = await Promise.all([recordedDefaultBranches(repoRoot), repositoryCommonDir(repoRoot)]);
  return publishReason(target, defaults, namedBranches(repository));
}

/* Named branches, per repository (keyed by its shared Git directory, so all
   its worktrees agree). Branch names only: no remotes, URLs or credentials. */
const KEY = "glyph.git.askBeforePublishing.v1";
const MAX_REPOSITORIES = 64;
const MAX_BRANCHES = 32;
type Named = Readonly<Record<string, readonly string[]>>;

export function validBranchName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0 && name.length <= 255 && !name.startsWith("-") && !/[\u0000-\u0020\u007f]/.test(name);
}

export function parseNamedBranches(raw: string | null): Named {
  let value: unknown;
  try { value = raw ? JSON.parse(raw) : {}; } catch { return {}; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, readonly string[]> = {};
  for (const [repository, branches] of Object.entries(value).slice(-MAX_REPOSITORIES)) {
    if (!repository || !Array.isArray(branches)) continue;
    const valid = [...new Set(branches.filter(validBranchName))].slice(-MAX_BRANCHES);
    if (valid.length) out[repository] = valid;
  }
  return out;
}

let current: Named = {};
try { current = parseNamedBranches(localStorage.getItem(KEY)); } catch { current = {}; }
let version = 0;
const listeners = new Set<() => void>();

const NONE: readonly string[] = [];

export function namedBranches(repository: string | null | undefined): readonly string[] {
  return (repository && current[repository]) || NONE;
}

/** Names `branch` as one to ask about in `repository`, or stops asking. The
 *  most recently changed repositories are kept, up to a fixed number. */
export function setNamedBranch(repository: string, branch: string, ask: boolean): void {
  if (!repository || !validBranchName(branch)) return;
  const own = namedBranches(repository).filter((name) => name !== branch);
  const next = ask ? [...own, branch].slice(-MAX_BRANCHES) : own;
  const entries = Object.entries(current).filter(([key]) => key !== repository);
  if (next.length) entries.push([repository, next]);
  current = Object.fromEntries(entries.slice(-MAX_REPOSITORIES));
  version += 1;
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* Kept for this session only. */ }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Changes whenever any repository's named branches change. */
export function useNamedBranchesVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

export function useNamedBranches(repository: string | null | undefined): readonly string[] {
  return useSyncExternalStore(subscribe, () => namedBranches(repository));
}
